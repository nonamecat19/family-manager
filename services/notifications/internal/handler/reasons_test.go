package handler

import (
	"testing"

	"connectrpc.com/connect"

	"github.com/nnc/family-manager/libs/go/rpc"
	notificationsv1 "github.com/nnc/family-manager/sdk/go/notifications/v1"
)

func TestForeignPushTokenCarriesAReason(t *testing.T) {
	h, _ := newHandler()
	owner := register("ExponentPushToken[shared]", notificationsv1.App_APP_FINANCE)
	owner.Msg.DeviceId = "device-one"
	if _, err := h.RegisterPushToken(asUser("11111111-1111-4111-8111-111111111111", ""), owner); err != nil {
		t.Fatalf("RegisterPushToken: %v", err)
	}
	other := register("ExponentPushToken[shared]", notificationsv1.App_APP_FINANCE)
	other.Msg.DeviceId = "device-two"

	_, err := h.RegisterPushToken(asUser("22222222-2222-4222-8222-222222222222", ""), other)

	if reason, _, _ := rpc.ReasonOf(err); connect.CodeOf(err) != connect.CodePermissionDenied || reason != rpc.ReasonPushTokenTaken {
		t.Fatalf("error = %v with reason %q", err, reason)
	}
}
