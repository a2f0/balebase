package com.balebase.app;

import android.graphics.Color;
import android.os.Bundle;
import androidx.core.view.WindowCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(PasswordManagerPlugin.class);
        super.onCreate(savedInstanceState);
        // Unlike androidx.activity's EdgeToEdge, this only configures layout and
        // leaves bar icon contrast alone. EdgeToEdge resets it to the system
        // theme on every configuration change, competing with src/systemBars.ts.
        // Capacitor's SystemBars plugin pads the window for the keyboard, and for
        // system bars and cutouts unless the page draws under them; padding here
        // as well doubles the gaps.
        WindowCompat.enableEdgeToEdge(getWindow());
        // Three-button navigation keeps the system's scrim, so its icons stay
        // readable at a side edge over the sidebar's ink in landscape.
        getWindow().setNavigationBarContrastEnforced(true);
        // Behind the WebView only; padded bars show the window background.
        findViewById(android.R.id.content).setBackgroundColor(Color.rgb(24, 25, 22));
    }
}
