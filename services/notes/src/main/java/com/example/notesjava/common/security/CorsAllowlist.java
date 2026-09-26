package com.example.notesjava.common.security;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpHeaders;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;

import java.time.Duration;
import java.util.Arrays;
import java.util.List;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

final class CorsAllowlist implements CorsConfigurationSource {

    private static final Pattern ORIGIN = Pattern.compile(
            "(http|https|tauri)://(?:\\[[0-9a-f:.]+\\]|[a-z0-9_](?:[a-z0-9_.-]*[a-z0-9_.])?)(?::([1-9][0-9]{0,4}))?");
    private static final Pattern CONNECT_PATH = Pattern.compile("/[A-Za-z0-9_]+\\.v[0-9]+\\.[A-Za-z0-9_]+/[^/]+");
    private static final String REST_PREFIX = "/api/";
    private static final List<String> CONNECT_METHODS = List.of("POST");
    private static final List<String> REST_METHODS = List.of("GET", "POST", "PUT", "DELETE");
    private static final List<String> ALLOWED_HEADERS =
            List.of("Authorization", "Connect-Protocol-Version", "Content-Type", "X-Request-Id");
    private static final Duration MAX_AGE = Duration.ofMinutes(10);
    private static final int MAX_PORT = 65535;

    private final Set<String> origins;

    private CorsAllowlist(Set<String> origins) {
        this.origins = origins;
    }

    static CorsAllowlist parse(String raw) {
        if (raw == null) {
            return new CorsAllowlist(Set.of());
        }
        return new CorsAllowlist(Arrays.stream(raw.split(","))
                .map(String::strip)
                .filter(entry -> !entry.isEmpty())
                .map(CorsAllowlist::requireOrigin)
                .collect(Collectors.toUnmodifiableSet()));
    }

    private static String requireOrigin(String origin) {
        Matcher parts = ORIGIN.matcher(origin);
        if (!parts.matches() || !validPort(parts.group(1), parts.group(2))) {
            throw new IllegalArgumentException("NOTES_CORS_ALLOWED_ORIGINS: \"" + origin
                    + "\" is not an origin: want scheme://host[:port] in lower case, scheme http, https or tauri,"
                    + " no wildcard, path or default port");
        }
        return origin;
    }

    private static boolean validPort(String scheme, String port) {
        if (port == null) {
            return true;
        }
        if (scheme.equals("http") && port.equals("80") || scheme.equals("https") && port.equals("443")) {
            return false;
        }
        return Integer.parseInt(port) <= MAX_PORT;
    }

    boolean isEmpty() {
        return origins.isEmpty();
    }

    @Override
    public CorsConfiguration getCorsConfiguration(HttpServletRequest request) {
        String origin = request.getHeader(HttpHeaders.ORIGIN);
        if (origin == null || !origins.contains(origin)) {
            return null;
        }
        List<String> methods = methodsFor(request.getRequestURI().substring(request.getContextPath().length()));
        String requested = request.getHeader(HttpHeaders.ACCESS_CONTROL_REQUEST_METHOD);
        String method = "OPTIONS".equals(request.getMethod()) && requested != null ? requested : request.getMethod();
        if (!methods.contains(method)) {
            return null;
        }
        CorsConfiguration configuration = new CorsConfiguration();
        configuration.setAllowedOrigins(List.of(origin));
        configuration.setAllowedMethods(methods);
        configuration.setAllowedHeaders(ALLOWED_HEADERS);
        configuration.setMaxAge(MAX_AGE);
        return configuration;
    }

    private static List<String> methodsFor(String path) {
        if (path.startsWith(REST_PREFIX)) {
            return REST_METHODS;
        }
        return CONNECT_PATH.matcher(path).matches() ? CONNECT_METHODS : List.of();
    }
}
