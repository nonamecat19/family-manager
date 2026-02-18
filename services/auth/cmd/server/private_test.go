package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/nnc/family-manager/libs/go/rpc"
	"github.com/nnc/family-manager/sdk/go/auth/v1/authv1connect"
	"github.com/nnc/family-manager/services/auth/internal/handler"
)

func post(t *testing.T, base, path, contentType, bearer string) int {
	t.Helper()
	req, err := http.NewRequestWithContext(t.Context(), http.MethodPost, base+path, strings.NewReader(`{}`))
	if err != nil {
		t.Fatalf("request: %v", err)
	}
	req.Header.Set("Content-Type", contentType)
	if bearer != "" {
		req.Header.Set("Authorization", "Bearer "+bearer)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("post %s: %v", path, err)
	}
	defer func() { _ = res.Body.Close() }()
	return res.StatusCode
}

func TestPublicListenerRejectsRedeemLinkToken(t *testing.T) {
	srv := httptest.NewServer(newMux(handler.New(handler.Options{}), testSigner(t), okPinger{}, nil))
	defer srv.Close()

	procedure := authv1connect.AuthServiceRedeemLinkTokenProcedure
	paths := []string{
		procedure,
		strings.Replace(procedure, "RedeemLinkToken", "Redeem%4CinkToken", 1),
		strings.Replace(procedure, "/RedeemLinkToken", "%2FRedeemLinkToken", 1),
		strings.Replace(procedure, "AuthService/", "AuthService//", 1),
		strings.Replace(procedure, "AuthService/", "AuthService/./", 1),
		procedure + "/",
	}
	for _, path := range paths {
		for _, contentType := range []string{"application/json", "application/grpc-web+json"} {
			if code := post(t, srv.URL, path, contentType, ""); code != http.StatusNotFound {
				t.Errorf("%s (%s) = %d, want 404", path, contentType, code)
			}
		}
	}
}

func TestPublicListenerServesNoMetrics(t *testing.T) {
	mux := newMux(handler.New(handler.Options{}), testSigner(t), okPinger{}, nil)
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, rpc.MetricsPath, nil))
	if rec.Code != http.StatusNotFound {
		t.Errorf("public %s = %d, want 404", rpc.MetricsPath, rec.Code)
	}
}

func TestPrivateListenerServesOnlyRedeemMetricsAndHealth(t *testing.T) {
	srv := httptest.NewServer(internalMux(handler.New(handler.Options{}), okPinger{}, nil))
	defer srv.Close()

	if code := post(t, srv.URL, authv1connect.AuthServiceRedeemLinkTokenProcedure, "application/json", ""); code != http.StatusBadRequest {
		t.Errorf("private redeem with an empty body = %d, want the handler's 400", code)
	}
	for _, procedure := range []string{
		authv1connect.AuthServiceLoginProcedure,
		authv1connect.AuthServiceRefreshProcedure,
		authv1connect.AuthServiceCreateLinkTokenProcedure,
		authv1connect.AuthServiceUnlinkProcedure,
		authv1connect.AuthServiceApproveDeviceLoginProcedure,
	} {
		if code := post(t, srv.URL, procedure, "application/json", ""); code != http.StatusNotFound {
			t.Errorf("private %s = %d, want 404", procedure, code)
		}
	}
	for _, path := range []string{rpc.MetricsPath, "/healthz"} {
		res, err := http.Get(srv.URL + path)
		if err != nil {
			t.Fatalf("get %s: %v", path, err)
		}
		_ = res.Body.Close()
		if res.StatusCode != http.StatusOK {
			t.Errorf("private %s = %d, want 200", path, res.StatusCode)
		}
	}
}
