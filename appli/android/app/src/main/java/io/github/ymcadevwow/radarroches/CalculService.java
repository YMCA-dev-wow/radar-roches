package io.github.ymcadevwow.radarroches;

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

/**
 * Calcul long de la page (récap de l'année) qui continue appli en arrière-plan ou écran éteint : service de premier plan
 * (sinon Android gèle l'appli au bout de quelques minutes) + processeur gardé éveillé, et notification avec barre de
 * progression. Arrêté par la page à la fin du calcul, et au plus tard après 1 h par sécurité.
 */
public class CalculService extends Service {
    static final String CANAL = "radar_calcul", CANAL_FIN = "radar_calcul_fin";
    static final int ID = 7101, ID_FIN = 7102;
    private PowerManager.WakeLock verrou;

    static void canaux(Context c) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        NotificationChannel a = new NotificationChannel(CANAL, "Calculs en cours", NotificationManager.IMPORTANCE_LOW);
        a.setShowBadge(false);
        nm.createNotificationChannel(a);
        nm.createNotificationChannel(new NotificationChannel(CANAL_FIN, "Calculs terminés", NotificationManager.IMPORTANCE_DEFAULT));
    }

    static PendingIntent ouvrirAppli(Context c) {
        Intent i = new Intent(c, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(c, 0, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static Notification enCours(Context c, String titre, String texte, int fait, int total) {
        return new NotificationCompat.Builder(c, CANAL)
            .setSmallIcon(android.R.drawable.ic_popup_sync)
            .setContentTitle(titre).setContentText(texte)
            .setProgress(Math.max(total, 1), Math.min(fait, Math.max(total, 1)), total <= 0)
            .setOngoing(true).setOnlyAlertOnce(true).setSilent(true)
            .setContentIntent(ouvrirAppli(c)).build();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        canaux(this);
        String titre = intent != null && intent.getStringExtra("titre") != null ? intent.getStringExtra("titre") : "Radar roches";
        String texte = intent != null && intent.getStringExtra("texte") != null ? intent.getStringExtra("texte") : "";
        Notification n = enCours(this, titre, texte, 0, 0);
        if (Build.VERSION.SDK_INT >= 29) startForeground(ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
        else startForeground(ID, n);
        if (verrou == null) {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            verrou = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "RadarRoches::calcul");
            verrou.setReferenceCounted(false);
        }
        verrou.acquire(60 * 60 * 1000L);
        return START_NOT_STICKY; // tué avec l'appli : la page reprendra où elle en était (bilans gardés séance par séance)
    }

    @Override
    public void onTimeout(int startId) { stopSelf(); } // limite d'Android 15 pour ce type de service

    @Override
    public void onDestroy() {
        if (verrou != null && verrou.isHeld()) verrou.release();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}
