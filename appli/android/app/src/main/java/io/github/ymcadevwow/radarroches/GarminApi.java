package io.github.ymcadevwow.radarroches;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * API personnelle de Garmin Connect (clé propre à chaque utilisateur), sans dépendance Android pour être essayée sur PC.
 * La clé donne un jeton de 24 h ; le jeton ouvre la liste des activités et leurs fichiers d'origine. Lecture seule.
 */
final class GarminApi {
    static final String BASE = "https://personal.connectapi.garmin.com";
    private static final int TAILLE_MAX = 40 * 1024 * 1024;

    /** code : « cle » (refusée), « limite » (trop de demandes), « reseau », « absent » (404), « garmin » (autre réponse) */
    static final class Erreur extends Exception {
        final String code;
        Erreur(String code, String message) { super(message); this.code = code; }
    }

    static String jeton(String cle) throws Erreur {
        String j = new String(appel("POST", "/personalapitoken-service/personal-api/personal-api-key/token", "ApiKey " + cle, "*/*"), StandardCharsets.UTF_8).trim();
        if (j.length() < 20 || j.indexOf('\n') >= 0 || j.startsWith("<")) throw new Erreur("garmin", "réponse inattendue");
        return j;
    }

    static String liste(String jeton, String depuis, int debut, int nombre) throws Erreur {
        if (!depuis.matches("\\d{4}-\\d{2}-\\d{2}")) throw new Erreur("garmin", "date incorrecte");
        return new String(appel("GET", "/activitylist-service/activities/search/activities?start=" + debut + "&limit=" + nombre + "&startDate=" + depuis,
            "Bearer " + jeton, "application/json"), StandardCharsets.UTF_8);
    }

    static byte[] fichier(String jeton, long id) throws Erreur {
        return appel("GET", "/download-service/files/activity/" + id, "Bearer " + jeton, "*/*");
    }

    private static byte[] appel(String methode, String chemin, String autorisation, String accepte) throws Erreur {
        try {
            URL u = new URL(BASE + chemin);
            for (int saut = 0; saut < 4; saut++) {
                HttpURLConnection c = (HttpURLConnection) u.openConnection();
                try {
                    c.setInstanceFollowRedirects(false); // suivies à la main : la clé et le jeton ne partent que chez Garmin
                    c.setConnectTimeout(20000); c.setReadTimeout(60000);
                    c.setRequestProperty("User-Agent", "import-fit/1.0");
                    c.setRequestProperty("Accept", accepte);
                    if (u.getHost().equals(new URL(BASE).getHost())) c.setRequestProperty("Authorization", autorisation);
                    c.setRequestMethod(methode);
                    if (methode.equals("POST")) { c.setDoOutput(true); c.setFixedLengthStreamingMode(0); c.getOutputStream().close(); }
                    int r = c.getResponseCode();
                    if (r >= 300 && r < 400 && methode.equals("GET") && c.getHeaderField("Location") != null) {
                        u = new URL(u, c.getHeaderField("Location"));
                        if (!u.getProtocol().equals("https")) throw new Erreur("garmin", "redirection non sécurisée");
                        continue;
                    }
                    if (r == 401 || r == 403) throw new Erreur("cle", "HTTP " + r);
                    if (r == 429) throw new Erreur("limite", "HTTP 429");
                    if (r == 404) throw new Erreur("absent", "HTTP 404");
                    if (r == 204) return new byte[0];
                    if (r != 200 && r != 201) throw new Erreur("garmin", "HTTP " + r);
                    try (InputStream in = c.getInputStream()) {
                        ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] t = new byte[16384]; int n;
                        while ((n = in.read(t)) > 0) { o.write(t, 0, n); if (o.size() > TAILLE_MAX) throw new Erreur("garmin", "fichier trop gros"); }
                        return o.toByteArray();
                    }
                } finally { c.disconnect(); }
            }
            throw new Erreur("garmin", "trop de redirections");
        } catch (IOException e) { throw new Erreur("reseau", "Garmin injoignable"); }
    }

    private GarminApi() {}
}
