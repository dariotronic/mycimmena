package it.mycimmena.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.app.ServiceCompat;

/**
 * Un lavoro lungo che deve andare avanti con il telefono bloccato o l'app in sottofondo: l'abbinamento dei titoli di
 * un'importazione. Senza un servizio in primo piano, pochi secondi dopo che l'app è uscita dallo schermo Android la
 * congela e il JavaScript si ferma (provato su Android 17: un ciclo di ricerche fermo per 90 secondi, ripartito solo
 * riaprendo l'app). Il lavoro lo fa la pagina; il servizio tiene sveglia l'app e mostra nella notifica a che punto è.
 * Lo comanda BackgroundTaskPlugin.
 *
 * Con lo schermo spento il servizio da solo non basta: il telefono sospende il processore e dopo un minuto la pagina si
 * ferma lo stesso (provato su un Honor con Android 17). Finché il servizio c'è, un wake lock parziale tiene sveglio il
 * processore (lo schermo resta spento), al massimo per un'ora.
 *
 * Tipo "dataSync" (manifest): da Android 15 ha al massimo sei ore al giorno, e allo scadere si ferma (onTimeout).
 */
public class BackgroundTaskService extends Service {
    static final String CHANNEL = "background-tasks";
    static final int ONGOING_ID = 4101;
    static final int DONE_ID = 4102;
    static final String EXTRA_TITLE = "title";
    static final String EXTRA_TEXT = "text";
    static final String EXTRA_PROGRESS = "progress";
    static final String EXTRA_MAX = "max";
    private static final int ACCENT = 0xFF2A4DFF;
    private static final long WAKE_LIMIT_MS = 60L * 60L * 1000L;
    private PowerManager.WakeLock wakeLock;

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        Notification notification = ongoing(
            this,
            intent != null ? intent.getStringExtra(EXTRA_TITLE) : null,
            intent != null ? intent.getStringExtra(EXTRA_TEXT) : null,
            intent != null ? intent.getIntExtra(EXTRA_PROGRESS, 0) : 0,
            intent != null ? intent.getIntExtra(EXTRA_MAX, 0) : 0
        );
        int type = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q ? ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC : 0;
        try {
            ServiceCompat.startForeground(this, ONGOING_ID, notification, type);
            keepAwake();
        } catch (RuntimeException error) {
            // Android può rifiutarlo (per esempio se l'app non è più sullo schermo): il lavoro va avanti finché può.
            stopSelf();
        }
        // Se Android chiude l'app, il lavoro della pagina non c'è più: niente riavvio. Si riprende riaprendo l'app.
        return START_NOT_STICKY;
    }

    @Override
    public void onTimeout(int startId, int fgsType) {
        stopSelf();
    }

    @Override
    public void onDestroy() {
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        wakeLock = null;
        super.onDestroy();
    }

    private void keepAwake() {
        if (wakeLock == null) {
            PowerManager power = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (power == null) return;
            wakeLock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "mycimmena:import");
            wakeLock.setReferenceCounted(false);
        }
        wakeLock.acquire(WAKE_LIMIT_MS);
    }

    static void ensureChannel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null || manager.getNotificationChannel(CHANNEL) != null) return;
        NotificationChannel channel = new NotificationChannel(CHANNEL, "Importazioni", NotificationManager.IMPORTANCE_LOW);
        channel.setDescription("L'avanzamento di un'importazione mentre l'app è in sottofondo.");
        channel.setShowBadge(false);
        manager.createNotificationChannel(channel);
    }

    // Il tocco sulla notifica riapre l'app dov'era.
    private static PendingIntent openApp(Context context) {
        Intent intent = new Intent(context, MainActivity.class)
            .setAction(Intent.ACTION_MAIN)
            .addCategory(Intent.CATEGORY_LAUNCHER)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
        return PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    static Notification ongoing(Context context, String title, String text, int progress, int max) {
        ensureChannel(context);
        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_mycimmena)
            .setColor(ACCENT)
            .setContentTitle(title != null && !title.isEmpty() ? title : "Importazione in corso")
            .setContentText(text != null ? text : "")
            .setContentIntent(openApp(context))
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setCategory(NotificationCompat.CATEGORY_PROGRESS)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE);
        if (max > 0) builder.setProgress(max, Math.max(0, Math.min(progress, max)), false);
        return builder.build();
    }

    static Notification done(Context context, String title, String text) {
        ensureChannel(context);
        return new NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_mycimmena)
            .setColor(ACCENT)
            .setContentTitle(title != null && !title.isEmpty() ? title : "Importazione")
            .setContentText(text)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
            .setContentIntent(openApp(context))
            .setAutoCancel(true)
            .build();
    }

    // Senza il permesso delle notifiche Android non le mostra, ma il servizio va avanti lo stesso.
    static void post(Context context, int id, Notification notification) {
        try {
            NotificationManagerCompat.from(context).notify(id, notification);
        } catch (SecurityException ignored) {
            // permesso delle notifiche negato
        }
    }
}
