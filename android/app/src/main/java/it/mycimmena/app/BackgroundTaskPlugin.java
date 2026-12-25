package it.mycimmena.app;

import android.app.Activity;
import android.content.Intent;
import android.view.WindowManager;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Lavori lunghi della pagina che vanno avanti anche con il telefono bloccato (BackgroundTaskService). Dal JavaScript:
 * Capacitor.Plugins.BackgroundTask (background-task.js).
 *
 * - start({ title, text, progress?, max? })  avvia il servizio con la sua notifica; va chiamato con l'app sullo schermo
 * - update({ title, text, progress, max })    aggiorna la notifica
 * - stop({ title?, done? })                   ferma il servizio; con `done` lascia una notifica che si chiude al tocco
 *
 * Da start a stop lo schermo non si spegne da solo finché l'app è davanti: con lo schermo spento la pagina si ferma
 * (BackgroundTaskService).
 */
@CapacitorPlugin(name = "BackgroundTask")
public class BackgroundTaskPlugin extends Plugin {

    @PluginMethod
    public void start(PluginCall call) {
        Intent intent = new Intent(getContext(), BackgroundTaskService.class)
            .putExtra(BackgroundTaskService.EXTRA_TITLE, call.getString("title", ""))
            .putExtra(BackgroundTaskService.EXTRA_TEXT, call.getString("text", ""))
            .putExtra(BackgroundTaskService.EXTRA_PROGRESS, call.getInt("progress", 0))
            .putExtra(BackgroundTaskService.EXTRA_MAX, call.getInt("max", 0));
        try {
            NotificationManagerCompat.from(getContext()).cancel(BackgroundTaskService.DONE_ID);
            ContextCompat.startForegroundService(getContext(), intent);
            keepScreenOn(true);
            call.resolve();
        } catch (RuntimeException error) {
            call.reject("Android non lascia lavorare l'app in sottofondo: tienila aperta finché non ha finito.");
        }
    }

    @PluginMethod
    public void update(PluginCall call) {
        BackgroundTaskService.post(
            getContext(),
            BackgroundTaskService.ONGOING_ID,
            BackgroundTaskService.ongoing(
                getContext(),
                call.getString("title", ""),
                call.getString("text", ""),
                call.getInt("progress", 0),
                call.getInt("max", 0)
            )
        );
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        getContext().stopService(new Intent(getContext(), BackgroundTaskService.class));
        keepScreenOn(false);
        NotificationManagerCompat.from(getContext()).cancel(BackgroundTaskService.ONGOING_ID);
        String done = call.getString("done", "");
        if (done != null && !done.isEmpty()) {
            BackgroundTaskService.post(
                getContext(),
                BackgroundTaskService.DONE_ID,
                BackgroundTaskService.done(getContext(), call.getString("title", ""), done)
            );
        }
        call.resolve();
    }

    private void keepScreenOn(boolean on) {
        Activity activity = getActivity();
        if (activity == null) return;
        activity.runOnUiThread(() -> {
            if (on) activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        });
    }
}
