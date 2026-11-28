package rpc

import (
	"errors"
	"maps"

	"connectrpc.com/connect"

	commonv1 "github.com/nnc/family-manager/sdk/go/common/v1"
)

const ReasonInternal = "internal"

func NewError(code connect.Code, reason string, err error, params map[string]string) *connect.Error {
	return WithReason(connect.NewError(code, err), reason, params)
}

func WithReason(err *connect.Error, reason string, params map[string]string) *connect.Error {
	detail, detailErr := connect.NewErrorDetail(&commonv1.ErrorReason{
		Reason: reason,
		Params: maps.Clone(params),
	})
	if detailErr == nil {
		err.AddDetail(detail)
	}
	return err
}

func ReasonOf(err error) (string, map[string]string, bool) {
	var cerr *connect.Error
	if !errors.As(err, &cerr) {
		return "", nil, false
	}
	for _, detail := range cerr.Details() {
		value, valueErr := detail.Value()
		if valueErr != nil {
			continue
		}
		if reason, ok := value.(*commonv1.ErrorReason); ok {
			return reason.GetReason(), reason.GetParams(), true
		}
	}
	return "", nil, false
}
