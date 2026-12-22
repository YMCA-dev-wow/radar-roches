package io.github.ymcadevwow.radarroches;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.DataInputStream;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Arrays;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Séances Garmin Connect (garmin.js). La clé personnelle est chiffrée par le coffre d'Android (Keystore), hors sauvegarde
 * Google, et n'est jamais rendue à la page : seuls la liste des activités et leurs fichiers le sont.
 */
@CapacitorPlugin(name = "Garmin")
public class GarminPlugin extends Plugin {
    private static final String ALIAS = "radar_garmin";
    private final ExecutorService file = Executors.newSingleThreadExecutor(); // une demande à la fois
    private String jeton = null;
    private long jetonT = 0;

    private interface Tache { void faire() throws Exception; }
    private void lancer(PluginCall call, Tache t) {
        file.execute(() -> {
            try { t.faire(); }
            catch (GarminApi.Erreur e) { call.reject(e.getMessage(), e.code); }
            catch (Exception e) { call.reject(e.getClass().getSimpleName(), "interne"); }
        });
    }

    private File coffre() { return new File(getContext().getNoBackupFilesDir(), "garmin_cle.bin"); }

    private static SecretKey secret(boolean creer) throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore"); ks.load(null);
        if (ks.containsAlias(ALIAS)) return (SecretKey) ks.getKey(ALIAS, null);
        if (!creer) return null;
        KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        g.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return g.generateKey();
    }

    // fichier : longueur du vecteur (1 octet), vecteur, clé chiffrée
    private void garder(String cle) throws Exception {
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding"); c.init(Cipher.ENCRYPT_MODE, secret(true));
        byte[] iv = c.getIV(), d = c.doFinal(cle.getBytes(StandardCharsets.UTF_8));
        try (FileOutputStream o = new FileOutputStream(coffre())) { o.write(iv.length); o.write(iv); o.write(d); }
    }

    private String cle() throws Exception {
        if (!coffre().exists()) throw new GarminApi.Erreur("sans_cle", "aucune clé");
        try {
            byte[] b = new byte[(int) coffre().length()];
            try (DataInputStream in = new DataInputStream(new FileInputStream(coffre()))) { in.readFully(b); }
            int n = b[0];
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.DECRYPT_MODE, secret(false), new GCMParameterSpec(128, Arrays.copyOfRange(b, 1, 1 + n)));
            return new String(c.doFinal(b, 1 + n, b.length - 1 - n), StandardCharsets.UTF_8);
        } catch (Exception e) { coffre().delete(); throw new GarminApi.Erreur("sans_cle", "clé illisible"); }
    }

    private String jeton() throws Exception {
        if (jeton == null || System.currentTimeMillis() - jetonT > 12 * 3600e3) { jeton = GarminApi.jeton(cle()); jetonT = System.currentTimeMillis(); }
        return jeton;
    }
    private interface Demande<T> { T avec(String jeton) throws Exception; }
    // jeton refusé : un nouveau est demandé une fois ; c'est alors la clé elle-même qui est refusée ou non
    private <T> T demander(Demande<T> d) throws Exception {
        try { return d.avec(jeton()); }
        catch (GarminApi.Erreur e) { if (!e.code.equals("cle") || jeton == null) throw e; jeton = null; return d.avec(jeton()); }
    }

    @PluginMethod
    public void etat(PluginCall call) { JSObject r = new JSObject(); r.put("relie", coffre().exists()); call.resolve(r); }

    /** { cle } : essayée chez Garmin, gardée seulement si elle est acceptée */
    @PluginMethod
    public void relier(PluginCall call) {
        String k = call.getString("cle", "").trim();
        if (k.length() < 8 || !k.matches("[\\x21-\\x7E]+")) { call.reject("clé incomplète", "cle"); return; }
        lancer(call, () -> { String j = GarminApi.jeton(k); garder(k); jeton = j; jetonT = System.currentTimeMillis(); call.resolve(); });
    }

    @PluginMethod
    public void oublier(PluginCall call) {
        lancer(call, () -> {
            jeton = null; coffre().delete();
            KeyStore ks = KeyStore.getInstance("AndroidKeyStore"); ks.load(null); if (ks.containsAlias(ALIAS)) ks.deleteEntry(ALIAS);
            call.resolve();
        });
    }

    /** { depuis: AAAA-MM-JJ, debut } → { json } : 50 activités au plus */
    @PluginMethod
    public void liste(PluginCall call) {
        String depuis = call.getString("depuis", ""); int debut = call.getInt("debut", 0);
        lancer(call, () -> { JSObject r = new JSObject(); r.put("json", demander(j -> GarminApi.liste(j, depuis, debut, 50))); call.resolve(r); });
    }

    /** { id } → { base64 } : fichier d'origine (.zip contenant le FIT) */
    @PluginMethod
    public void fichier(PluginCall call) {
        String id = call.getString("id", "");
        if (!id.matches("\\d{1,18}")) { call.reject("identifiant incorrect", "garmin"); return; }
        lancer(call, () -> { JSObject r = new JSObject(); r.put("base64", Base64.encodeToString(demander(j -> GarminApi.fichier(j, Long.parseLong(id))), Base64.NO_WRAP)); call.resolve(r); });
    }

    /** bouton « Coller » : le presse-papiers n'est pas lisible par la page */
    @PluginMethod
    public void coller(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            JSObject r = new JSObject(); String t = "";
            try {
                ClipData d = ((ClipboardManager) getContext().getSystemService(Context.CLIPBOARD_SERVICE)).getPrimaryClip();
                if (d != null && d.getItemCount() > 0 && d.getItemAt(0).getText() != null) t = d.getItemAt(0).getText().toString().trim();
            } catch (Exception e) { /* presse-papiers refusé : saisie à la main */ }
            r.put("texte", t.length() <= 4000 ? t : ""); call.resolve(r);
        });
    }

    @Override
    protected void handleOnDestroy() { file.shutdown(); }
}
