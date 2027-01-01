import {
  BrandMark,
  Button,
  EmptyState,
  Icon,
  Page,
  PageBody,
  PageHeader,
} from "@balebase/ui/react";
import { type ComponentProps, type ReactNode, useEffect } from "react";
import {
  accountReturnPath,
  addAccountPath,
  invitationIdForPath,
  workspaceContentKey,
} from "./account/accountNavigation";
import { useAccountSessions } from "./account/accountSessions";
import { AuthPage } from "./auth/AuthPage";
import type { AuthenticationAction } from "./auth/authActions";
import { useSessionRefetch } from "./auth/useSessionRefetch";
import { BackgroundChecksAccessContext } from "./backgroundChecks/BackgroundChecksAccess";
import { balebase } from "./balebase";
import { SigningPage } from "./contracts/SigningPage";
import {
  useDiscardedFinance,
  useRevokedFinanceCleanup,
} from "./finance/useRevokedFinanceCleanup";
import { Library } from "./library/Library";
import { DeviceContext } from "./offline/offlineContext";
import { useOfflineSlot } from "./offline/offlineSlot";
import { useOfflineRoute } from "./offline/useOfflineRoute";
import { useLinkedOrganization } from "./organizations/linkedOrganization";
import { OrganizationGate } from "./organizations/OrganizationGate";
import {
  canManageOrganization,
  hasRole,
} from "./organizations/organizationState";
import { PaidFeaturesContext } from "./organizations/PaidFeatures";
import { useOrganizationAccess } from "./organizations/useOrganizationAccess";
import { PageRouteProvider, usePageRoute } from "./routing/PageRoute";
import { PageStack } from "./routing/PageStack";
import type { Navigate } from "./routing/route";
import { useWorkspaceNavigation } from "./routing/workspaceHistory";
import { authCallbackUrl } from "./shared/config";
import { useSession } from "./shared/useSession";
import { capabilityGate } from "./workspace/capabilityGate";
import {
  currentLocation,
  guardWorkspaceChange,
  openSessionPage,
  useDismissDialogsOnWorkspaceChange,
} from "./workspace/navigationGuard";
import {
  type OrganizationSession,
  useWorkspaceOrganizations,
} from "./workspace/useWorkspaceOrganizations";
import { WorkspaceShell, type WorkspaceUser } from "./workspace/WorkspaceShell";
import {
  isRootAdminPath,
  movedWorkspacePath,
  organizationPathRequiresAccess,
  signingTokenForPath,
} from "./workspace/workspacePaths";
import { workspacePage, workspaceRoute } from "./workspace/workspaceRoutes";

export function App() {
  const { data: session, error, isPending, refetch } = useSession();
  const sessionRefetch = useSessionRefetch(session, isPending, error, refetch);
  const navigation = useWorkspaceNavigation(movedWorkspacePath);
  const { navigate } = navigation;
  const { pathname } = navigation.route;
  const isAddAccountPage = pathname === "/add-account";
  const isResetPage = pathname === "/reset-password";
  const verification = verificationFeedback();
  const workspace = useWorkspaceOrganizations(session, () => refetch());
  useLinkedOrganization(workspace, navigate);
  const access = useOrganizationAccess(
    session?.user.id,
    workspace.activeOrganizationId,
  );
  useRevokedFinanceCleanup(session?.user.id, workspace, access);
  const accounts = useAccountSessions(session, () => refetch());

  const device = useOfflineRoute(
    session,
    workspace,
    access,
    pathname,
    navigate,
    error,
  );
  useDismissDialogsOnWorkspaceChange(session, workspace.activeOrganizationId);

  useEffect(() => {
    if (verification.shouldClear)
      navigate(window.location.pathname, { replace: true });
  }, [navigate, verification.shouldClear]);

  const offlineRoute = device.page;
  const offline = useOfflineSlot(offlineRoute?.page);
  return (
    <PageRouteProvider value={navigation}>
      <DeviceContext.Provider value={device.device}>
        {routeContent()}
        {offline.portal}
      </DeviceContext.Provider>
    </PageRouteProvider>
  );

  function routeContent() {
    // Signers open these from emailed links, signed in or not.
    const signingToken = signingTokenForPath(pathname);
    if (signingToken) return <SigningPage token={signingToken} />;

    if (offlineRoute?.standalone) return offline.slot;

    // The sign-in page stays through background refetches; see useSessionRefetch.
    const background = sessionRefetch.background && !session;
    if (isPending && !background) {
      return <LoadingScreen />;
    }

    if (error && !isResetPage && !background) {
      return <SessionError onRetry={() => void refetch()} />;
    }

    if (isAddAccountPage || isResetPage || !session) {
      return (
        <AuthenticationRoute
          activeSessionToken={session?.session.token}
          addingAccount={isAddAccountPage}
          // Replace, not push: Back must not return to the spent reset link.
          leaveResetPage={(destination) =>
            navigate(destination, { replace: true })
          }
          navigate={navigate}
          pathname={pathname}
          refetchSession={sessionRefetch.request}
          resettingPassword={isResetPage}
          sessionPresent={Boolean(session)}
          verification={verification}
        />
      );
    }

    return (
      <AuthenticatedWorkspace
        accounts={accounts}
        access={access}
        navigate={navigate}
        offlinePage={offline.slot}
        pathname={pathname}
        onSessionChanged={() => refetch()}
        session={session}
        verificationNotice={verification.notice}
        workspace={workspace}
      />
    );
  }
}

function AuthenticationRoute({
  activeSessionToken,
  addingAccount,
  leaveResetPage,
  navigate,
  pathname,
  refetchSession,
  resettingPassword,
  sessionPresent,
  verification,
}: {
  activeSessionToken: string | undefined;
  addingAccount: boolean;
  leaveResetPage: (destination: string) => void;
  navigate: (pathname: string) => void;
  pathname: string;
  refetchSession: () => Promise<unknown>;
  resettingPassword: boolean;
  sessionPresent: boolean;
  verification: ReturnType<typeof verificationFeedback>;
}) {
  const returnTo = accountReturnPath(
    window.location.search,
    window.location.href,
  );
  const invitationNotice =
    pathname === "/invite"
      ? "Sign in or create an account with the invited email address to continue."
      : verification.notice;
  return (
    <AuthPage
      initialError={verification.error}
      initialMode={resettingPassword ? "reset" : "sign-in"}
      initialNotice={
        addingAccount
          ? "Sign in to keep another account available on this browser."
          : invitationNotice
      }
      initialNoticeTone={
        !addingAccount && pathname !== "/invite" && verification.notice
          ? "success"
          : "info"
      }
      onAuthenticated={async (action: AuthenticationAction) => {
        const invitationId =
          action === "sign-up"
            ? invitationIdForPath(
                addingAccount ? returnTo : currentLocation(),
                window.location.href,
              )
            : undefined;
        if (invitationId) {
          const result = await balebase().auth.organization.acceptInvitation({
            invitationId,
          });
          if (result.error) {
            await refetchSession();
            throw new Error(
              result.error.message ?? "Could not accept this invitation.",
            );
          }
        }
        await refetchSession();
        if (invitationId) {
          navigate("/organization");
        } else if (addingAccount) {
          navigate(returnTo);
        }
      }}
      onCancel={
        sessionPresent && addingAccount
          ? async () => {
              if (!activeSessionToken) return;
              const result = await balebase().auth.multiSession.setActive({
                sessionToken: activeSessionToken,
              });
              if (result.error) {
                throw new Error(
                  result.error.message ?? "Could not return to your account.",
                );
              }
              await refetchSession();
              navigate(returnTo);
            }
          : undefined
      }
      onLeaveReset={async () => {
        // A reset revokes that account's sessions. A session that survives it,
        // or going back without resetting, keeps its account: sign-in then
        // adds the reset account beside it.
        if (sessionPresent && (await sessionSurvives())) {
          leaveResetPage("/add-account");
          return;
        }
        if (sessionPresent) await refetchSession();
        leaveResetPage("/");
      }}
      variant={addingAccount ? "add-account" : "default"}
    />
  );
}

interface AuthenticatedSession extends OrganizationSession {
  session: OrganizationSession["session"] & { token: string };
  user: WorkspaceUser & {
    defaultOrganizationId?: string | null | undefined;
    id: string;
  };
}

function AuthenticatedWorkspace({
  access,
  accounts,
  navigate,
  offlinePage,
  onSessionChanged,
  pathname,
  session,
  verificationNotice,
  workspace,
}: {
  access: ReturnType<typeof useOrganizationAccess>;
  accounts: ReturnType<typeof useAccountSessions>;
  navigate: Navigate;
  offlinePage: ReactNode;
  onSessionChanged: () => Promise<unknown>;
  pathname: string;
  session: AuthenticatedSession;
  verificationNotice: string | undefined;
  workspace: ReturnType<typeof useWorkspaceOrganizations>;
}) {
  const blocked = blockedWorkspaceContent(
    access,
    navigate,
    pathname,
    session,
    workspace,
  );
  // Keep device work visible while access loads.
  if (blocked && !offlinePage) return blocked;
  const contentKey = workspaceContentKey(
    pathname,
    session.user.id,
    workspace.activeOrganizationId,
  );
  // Signing in there changes the session; navigating asks about the rest.
  const addAccount = () =>
    openSessionPage((from) => navigate(addAccountPath(from)));
  const hasWorkspace = workspace.organizations.length > 0;
  const showContent =
    hasWorkspace ||
    !organizationPathRequiresAccess(pathname) ||
    pathname === "/inbox";
  return (
    <WorkspaceShell
      accountLoadError={accounts.loadError}
      accounts={accounts.accounts}
      activePage={workspaceRoute(pathname).page}
      activeOrganizationId={workspace.activeOrganizationId}
      activeSessionToken={session.session.token}
      canAccessBackgroundChecks={access.can("background_checks")}
      canAccessFinance={access.can("finance")}
      contentKey={contentKey}
      onAccountChange={guardWorkspaceChange(accounts.switchAccount)}
      onAccountSettings={() => navigate("/account")}
      onAddAccount={addAccount}
      onNavigate={navigate}
      onOrganizationCreate={guardWorkspaceChange(workspace.createOrganization)}
      onOrganizationChange={guardWorkspaceChange(workspace.switchOrganization)}
      onRefreshAccounts={accounts.refresh}
      onSignOut={guardWorkspaceChange(accounts.signOutActiveAccount)}
      organizations={workspace.organizations}
      user={session.user}
    >
      <PaidFeaturesContext value={access.paidFeaturesEnabled}>
        <BackgroundChecksAccessContext value={access.can("background_checks")}>
          {/* Device pages check their own access. */}
          {offlinePage ?? (
            <OrganizationGate
              access={access}
              navigate={navigate}
              pathname={pathname}
              signOut={guardWorkspaceChange(accounts.signOutActiveAccount)}
            >
              {showContent ? (
                <WorkspacePages
                  access={access}
                  addAccount={() => void addAccount()}
                  onSessionChanged={onSessionChanged}
                  user={session.user}
                  verificationNotice={verificationNotice}
                  workspace={workspace}
                />
              ) : (
                <NoOrganization />
              )}
            </OrganizationGate>
          )}
        </BackgroundChecksAccessContext>
      </PaidFeaturesContext>
    </WorkspaceShell>
  );
}

/** The routed page, over the lists that Back can return to. */
function WorkspacePages({
  access,
  addAccount,
  onSessionChanged,
  user,
  verificationNotice,
  workspace,
}: Pick<
  ComponentProps<typeof AuthenticatedWorkspace>,
  "access" | "onSessionChanged" | "verificationNotice" | "workspace"
> & { addAccount: () => void; user: AuthenticatedSession["user"] }) {
  const discardWhen = useDiscardedFinance(
    user.id,
    workspace.activeOrganizationId,
  );
  const { navigate: navigateWorkspace } = usePageRoute();
  return (
    <PageStack
      access={access.granted}
      discardWhen={discardWhen}
      pageFor={workspacePage}
      render={({ navigate, route: { pathname, search } }) =>
        workspaceRoute(pathname).render({
          access,
          addAccount,
          library: (
            <Library
              initialNotice={verificationNotice}
              onNavigate={navigate}
              onResendVerification={() => resendVerification(user.email)}
              pathname={pathname}
              user={user}
            />
          ),
          navigate,
          onOrganizationDeleted: async () => {
            await workspace.refresh();
            // By now another organization may show in place of the page that
            // asked, which can no longer navigate.
            navigateWorkspace("/");
          },
          onSecurityChanged: async () => {
            await onSessionChanged();
            await access.refresh();
          },
          pathname,
          search,
          user,
          workspace,
        })
      }
    />
  );
}

/** A loading or access-denied screen when the path can't be shown yet. */
function blockedWorkspaceContent(
  access: ReturnType<typeof useOrganizationAccess>,
  navigate: (pathname: string) => void,
  pathname: string,
  session: AuthenticatedSession,
  workspace: ReturnType<typeof useWorkspaceOrganizations>,
) {
  if (workspace.isPending) return <LoadingScreen />;
  if (isRootAdminPath(pathname) && !hasRole(session.user.role, "admin")) {
    return <AdminAccessDenied onNavigate={() => navigate("/")} />;
  }
  if (organizationPathRequiresAccess(pathname) && access.isPending) {
    return <LoadingScreen />;
  }
  const gate = capabilityGate(pathname, {
    can: access.can,
    confirmed: access.confirmed,
    paidFeaturesEnabled: access.paidFeaturesEnabled,
    requirementPending: Boolean(
      access.twoFactorRequirement || access.seatRequirement,
    ),
  });
  if (gate?.reason === "paidFeaturesDisabled") {
    const canManage = canManageOrganization(access.memberRole);
    return (
      <FatalState
        action={
          canManage ? "Open organization settings" : "Return to your library"
        }
        message="Paid features are disabled for this organization. An owner or admin can enable them in Organization settings."
        onAction={() => navigate(canManage ? "/organization" : "/")}
      />
    );
  }
  if (gate) {
    return (
      <FeatureAccessDenied
        message={gate.message}
        onNavigate={() => navigate("/")}
      />
    );
  }
  return undefined;
}

function NoOrganization() {
  return (
    <Page narrow>
      <PageHeader eyebrow="Workspace" title="Create an organization" />
      <PageBody>
        <EmptyState
          icon="organization"
          title="You don’t have an active organization"
        >
          Use the organization control in the sidebar to create one.
        </EmptyState>
      </PageBody>
    </Page>
  );
}

async function resendVerification(email: string) {
  const result = await balebase().auth.sendVerificationEmail({
    callbackURL: authCallbackUrl("/?verified=true"),
    email,
  });
  if (result.error) {
    throw new Error(
      result.error.message ?? "Could not send verification email.",
    );
  }
}

function AdminAccessDenied({ onNavigate }: { onNavigate: () => void }) {
  return (
    <FatalState
      action="Return to your library"
      message="Administrator access is required."
      onAction={onNavigate}
    />
  );
}

function FeatureAccessDenied({
  message,
  onNavigate,
}: {
  message: string;
  onNavigate: () => void;
}) {
  return (
    <FatalState
      action="Return to your library"
      message={message}
      onAction={onNavigate}
    />
  );
}

/** Whether this browser still has a session; false when that is unknown. */
async function sessionSurvives() {
  try {
    const { data } = await balebase().auth.getSession();
    return Boolean(data);
  } catch {
    // Unreachable: the refetch that follows reports it as a session error.
    return false;
  }
}

function SessionError({ onRetry }: { onRetry: () => void }) {
  return (
    <FatalState
      action="Try again"
      message="We couldn’t load your session."
      onAction={onRetry}
    />
  );
}

function FatalState({
  action,
  message,
  onAction,
}: {
  action: string;
  message: string;
  onAction: () => void;
}) {
  return (
    <div className="fatalState">
      <div className="card fatalCard">
        <span className="emptyStateIcon">
          <Icon name="alert" size={22} />
        </span>
        <h1 className="cardTitle">{message}</h1>
        <Button onClick={onAction} variant="primary">
          {action}
        </Button>
      </div>
    </div>
  );
}

function verificationFeedback() {
  const parameters = new URLSearchParams(window.location.search);
  if (parameters.get("verified") !== "true") {
    return { shouldClear: false };
  }

  if (parameters.has("error")) {
    return {
      error:
        "That verification link is invalid or expired. Request a new one after signing in.",
      shouldClear: true,
    };
  }

  return {
    notice: "Email verified. Thanks for confirming your address.",
    shouldClear: true,
  };
}

function LoadingScreen() {
  return (
    <div className="loadingScreen onDark" role="status">
      <span className="srOnly">Loading session</span>
      <BrandMark className="loadingMark" />
    </div>
  );
}
