package it.mycimmena.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Plugin dell'app (non da npm): aggiornamento scaricato e installato dall'app stessa, serata nel calendario,
        // importazioni che vanno avanti con il telefono bloccato.
        registerPlugin(UpdaterPlugin.class);
        registerPlugin(CalendarPlugin.class);
        registerPlugin(BackgroundTaskPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
