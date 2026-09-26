package rpc

import (
	"fmt"
	"net/http"
	"regexp"
	"strconv"
	"strings"
)

const (
	corsAllowedHeaders = "Authorization, Connect-Protocol-Version, Content-Type, X-Request-Id"
	corsMaxAgeSeconds  = "600"
	maxPort            = 65535
)

var originPattern = regexp.MustCompile(`^(http|https|tauri)://(?:\[[0-9a-f:.]+\]|[a-z0-9_](?:[a-z0-9_.-]*[a-z0-9_.])?)(?::([1-9][0-9]{0,4}))?$`)

var connectPathPattern = regexp.MustCompile(`^/[A-Za-z0-9_]+\.v[0-9]+\.[A-Za-z0-9_]+/[^/]+$`)

func ParseAllowedOrigins(raw string) ([]string, error) {
	var origins []string
	for entry := range strings.SplitSeq(raw, ",") {
		origin := strings.TrimSpace(entry)
		if origin == "" {
			continue
		}
		if !validOrigin(origin) {
			return nil, fmt.Errorf("%q is not an origin: want scheme://host[:port] in lower case, scheme http, https or tauri, no wildcard, path or default port", origin)
		}
		origins = append(origins, origin)
	}
	return origins, nil
}

func validOrigin(origin string) bool {
	parts := originPattern.FindStringSubmatch(origin)
	if parts == nil {
		return false
	}
	scheme, port := parts[1], parts[2]
	if port == "" {
		return true
	}
	if (scheme == "http" && port == "80") || (scheme == "https" && port == "443") {
		return false
	}
	number, err := strconv.Atoi(port)
	return err == nil && number <= maxPort
}

func CORS(allowedOrigins []string, next http.Handler) http.Handler {
	if len(allowedOrigins) == 0 {
		return next
	}
	allowed := make(map[string]bool, len(allowedOrigins))
	for _, origin := range allowedOrigins {
		allowed[origin] = true
	}

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !connectPathPattern.MatchString(r.URL.Path) {
			next.ServeHTTP(w, r)
			return
		}
		header := w.Header()
		header.Add("Vary", "Origin")
		origin := r.Header.Get("Origin")

		if r.Method == http.MethodOptions {
			header.Add("Vary", "Access-Control-Request-Method")
			header.Add("Vary", "Access-Control-Request-Headers")
			if allowed[origin] && r.Header.Get("Access-Control-Request-Method") == http.MethodPost {
				header.Set("Access-Control-Allow-Origin", origin)
				header.Set("Access-Control-Allow-Methods", http.MethodPost)
				header.Set("Access-Control-Allow-Headers", corsAllowedHeaders)
				header.Set("Access-Control-Max-Age", corsMaxAgeSeconds)
				w.WriteHeader(http.StatusNoContent)
				return
			}
		}

		if allowed[origin] && r.Method == http.MethodPost {
			header.Set("Access-Control-Allow-Origin", origin)
		}
		next.ServeHTTP(w, r)
	})
}
