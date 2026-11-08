package handler

import (
	"context"

	"connectrpc.com/connect"

	financev1 "github.com/nnc/family-manager/sdk/go/finance/v1"
	"github.com/nnc/family-manager/sdk/go/finance/v1/financev1connect"
)

func (h *Handler) BootstrapHousehold(
	ctx context.Context, req *connect.Request[financev1.BootstrapHouseholdRequest],
) (*connect.Response[financev1.BootstrapHouseholdResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceBootstrapHouseholdProcedure, req, (*Handler).bootstrapHousehold)
}

func (h *Handler) UpdateFinanceSettings(
	ctx context.Context, req *connect.Request[financev1.UpdateFinanceSettingsRequest],
) (*connect.Response[financev1.UpdateFinanceSettingsResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceUpdateFinanceSettingsProcedure, req, (*Handler).updateFinanceSettings)
}

func (h *Handler) SetOverspendNotifications(
	ctx context.Context, req *connect.Request[financev1.SetOverspendNotificationsRequest],
) (*connect.Response[financev1.SetOverspendNotificationsResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceSetOverspendNotificationsProcedure, req, (*Handler).setOverspendNotifications)
}

func (h *Handler) CreateAccount(
	ctx context.Context, req *connect.Request[financev1.CreateAccountRequest],
) (*connect.Response[financev1.CreateAccountResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceCreateAccountProcedure, req, (*Handler).createAccount)
}

func (h *Handler) UpdateAccount(
	ctx context.Context, req *connect.Request[financev1.UpdateAccountRequest],
) (*connect.Response[financev1.UpdateAccountResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceUpdateAccountProcedure, req, (*Handler).updateAccount)
}

func (h *Handler) ArchiveAccount(
	ctx context.Context, req *connect.Request[financev1.ArchiveAccountRequest],
) (*connect.Response[financev1.ArchiveAccountResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceArchiveAccountProcedure, req, (*Handler).archiveAccount)
}

func (h *Handler) DeleteAccount(
	ctx context.Context, req *connect.Request[financev1.DeleteAccountRequest],
) (*connect.Response[financev1.DeleteAccountResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceDeleteAccountProcedure, req, (*Handler).deleteAccount)
}

func (h *Handler) ReorderAccounts(
	ctx context.Context, req *connect.Request[financev1.ReorderAccountsRequest],
) (*connect.Response[financev1.ReorderAccountsResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceReorderAccountsProcedure, req, (*Handler).reorderAccounts)
}

func (h *Handler) TransferBetweenAccounts(
	ctx context.Context, req *connect.Request[financev1.TransferBetweenAccountsRequest],
) (*connect.Response[financev1.TransferBetweenAccountsResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceTransferBetweenAccountsProcedure, req, (*Handler).transferBetweenAccounts)
}

func (h *Handler) CreateCategoryGroup(
	ctx context.Context, req *connect.Request[financev1.CreateCategoryGroupRequest],
) (*connect.Response[financev1.CreateCategoryGroupResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceCreateCategoryGroupProcedure, req, (*Handler).createCategoryGroup)
}

func (h *Handler) UpdateCategoryGroup(
	ctx context.Context, req *connect.Request[financev1.UpdateCategoryGroupRequest],
) (*connect.Response[financev1.UpdateCategoryGroupResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceUpdateCategoryGroupProcedure, req, (*Handler).updateCategoryGroup)
}

func (h *Handler) DeleteCategoryGroup(
	ctx context.Context, req *connect.Request[financev1.DeleteCategoryGroupRequest],
) (*connect.Response[financev1.DeleteCategoryGroupResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceDeleteCategoryGroupProcedure, req, (*Handler).deleteCategoryGroup)
}

func (h *Handler) ReorderCategoryGroups(
	ctx context.Context, req *connect.Request[financev1.ReorderCategoryGroupsRequest],
) (*connect.Response[financev1.ReorderCategoryGroupsResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceReorderCategoryGroupsProcedure, req, (*Handler).reorderCategoryGroups)
}

func (h *Handler) CreateCategory(
	ctx context.Context, req *connect.Request[financev1.CreateCategoryRequest],
) (*connect.Response[financev1.CreateCategoryResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceCreateCategoryProcedure, req, (*Handler).createCategory)
}

func (h *Handler) UpdateCategory(
	ctx context.Context, req *connect.Request[financev1.UpdateCategoryRequest],
) (*connect.Response[financev1.UpdateCategoryResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceUpdateCategoryProcedure, req, (*Handler).updateCategory)
}

func (h *Handler) MoveCategory(
	ctx context.Context, req *connect.Request[financev1.MoveCategoryRequest],
) (*connect.Response[financev1.MoveCategoryResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceMoveCategoryProcedure, req, (*Handler).moveCategory)
}

func (h *Handler) DeleteCategory(
	ctx context.Context, req *connect.Request[financev1.DeleteCategoryRequest],
) (*connect.Response[financev1.DeleteCategoryResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceDeleteCategoryProcedure, req, (*Handler).deleteCategory)
}

func (h *Handler) ReorderCategories(
	ctx context.Context, req *connect.Request[financev1.ReorderCategoriesRequest],
) (*connect.Response[financev1.ReorderCategoriesResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceReorderCategoriesProcedure, req, (*Handler).reorderCategories)
}

func (h *Handler) CreateTransaction(
	ctx context.Context, req *connect.Request[financev1.CreateTransactionRequest],
) (*connect.Response[financev1.CreateTransactionResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceCreateTransactionProcedure, req, (*Handler).createTransaction)
}

func (h *Handler) UpdateTransaction(
	ctx context.Context, req *connect.Request[financev1.UpdateTransactionRequest],
) (*connect.Response[financev1.UpdateTransactionResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceUpdateTransactionProcedure, req, (*Handler).updateTransaction)
}

func (h *Handler) DeleteTransaction(
	ctx context.Context, req *connect.Request[financev1.DeleteTransactionRequest],
) (*connect.Response[financev1.DeleteTransactionResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceDeleteTransactionProcedure, req, (*Handler).deleteTransaction)
}

func (h *Handler) CreateTemplate(
	ctx context.Context, req *connect.Request[financev1.CreateTemplateRequest],
) (*connect.Response[financev1.CreateTemplateResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceCreateTemplateProcedure, req, (*Handler).createTemplate)
}

func (h *Handler) UpdateTemplate(
	ctx context.Context, req *connect.Request[financev1.UpdateTemplateRequest],
) (*connect.Response[financev1.UpdateTemplateResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceUpdateTemplateProcedure, req, (*Handler).updateTemplate)
}

func (h *Handler) DeleteTemplate(
	ctx context.Context, req *connect.Request[financev1.DeleteTemplateRequest],
) (*connect.Response[financev1.DeleteTemplateResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceDeleteTemplateProcedure, req, (*Handler).deleteTemplate)
}

func (h *Handler) ReorderTemplates(
	ctx context.Context, req *connect.Request[financev1.ReorderTemplatesRequest],
) (*connect.Response[financev1.ReorderTemplatesResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceReorderTemplatesProcedure, req, (*Handler).reorderTemplates)
}

func (h *Handler) LogTemplate(
	ctx context.Context, req *connect.Request[financev1.LogTemplateRequest],
) (*connect.Response[financev1.LogTemplateResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceLogTemplateProcedure, req, (*Handler).logTemplate)
}

func (h *Handler) CreateBudget(
	ctx context.Context, req *connect.Request[financev1.CreateBudgetRequest],
) (*connect.Response[financev1.CreateBudgetResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceCreateBudgetProcedure, req, (*Handler).createBudget)
}

func (h *Handler) UpdateBudget(
	ctx context.Context, req *connect.Request[financev1.UpdateBudgetRequest],
) (*connect.Response[financev1.UpdateBudgetResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceUpdateBudgetProcedure, req, (*Handler).updateBudget)
}

func (h *Handler) DeleteBudget(
	ctx context.Context, req *connect.Request[financev1.DeleteBudgetRequest],
) (*connect.Response[financev1.DeleteBudgetResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceDeleteBudgetProcedure, req, (*Handler).deleteBudget)
}

func (h *Handler) CreateRecurringPayment(
	ctx context.Context, req *connect.Request[financev1.CreateRecurringPaymentRequest],
) (*connect.Response[financev1.CreateRecurringPaymentResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceCreateRecurringPaymentProcedure, req, (*Handler).createRecurringPayment)
}

func (h *Handler) UpdateRecurringPayment(
	ctx context.Context, req *connect.Request[financev1.UpdateRecurringPaymentRequest],
) (*connect.Response[financev1.UpdateRecurringPaymentResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceUpdateRecurringPaymentProcedure, req, (*Handler).updateRecurringPayment)
}

func (h *Handler) DeleteRecurringPayment(
	ctx context.Context, req *connect.Request[financev1.DeleteRecurringPaymentRequest],
) (*connect.Response[financev1.DeleteRecurringPaymentResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceDeleteRecurringPaymentProcedure, req, (*Handler).deleteRecurringPayment)
}

func (h *Handler) PostRecurringOccurrence(
	ctx context.Context, req *connect.Request[financev1.PostRecurringOccurrenceRequest],
) (*connect.Response[financev1.PostRecurringOccurrenceResponse], error) {
	return once(ctx, h, financev1connect.FinanceServicePostRecurringOccurrenceProcedure, req, (*Handler).postRecurringOccurrence)
}

func (h *Handler) SkipRecurringOccurrence(
	ctx context.Context, req *connect.Request[financev1.SkipRecurringOccurrenceRequest],
) (*connect.Response[financev1.SkipRecurringOccurrenceResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceSkipRecurringOccurrenceProcedure, req, (*Handler).skipRecurringOccurrence)
}

func (h *Handler) UpsertReminder(
	ctx context.Context, req *connect.Request[financev1.UpsertReminderRequest],
) (*connect.Response[financev1.UpsertReminderResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceUpsertReminderProcedure, req, (*Handler).upsertReminder)
}

func (h *Handler) DeleteReminder(
	ctx context.Context, req *connect.Request[financev1.DeleteReminderRequest],
) (*connect.Response[financev1.DeleteReminderResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceDeleteReminderProcedure, req, (*Handler).deleteReminder)
}

func (h *Handler) AddWidget(
	ctx context.Context, req *connect.Request[financev1.AddWidgetRequest],
) (*connect.Response[financev1.AddWidgetResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceAddWidgetProcedure, req, (*Handler).addWidget)
}

func (h *Handler) UpdateWidget(
	ctx context.Context, req *connect.Request[financev1.UpdateWidgetRequest],
) (*connect.Response[financev1.UpdateWidgetResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceUpdateWidgetProcedure, req, (*Handler).updateWidget)
}

func (h *Handler) RemoveWidget(
	ctx context.Context, req *connect.Request[financev1.RemoveWidgetRequest],
) (*connect.Response[financev1.RemoveWidgetResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceRemoveWidgetProcedure, req, (*Handler).removeWidget)
}

func (h *Handler) CreateInvestment(
	ctx context.Context, req *connect.Request[financev1.CreateInvestmentRequest],
) (*connect.Response[financev1.CreateInvestmentResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceCreateInvestmentProcedure, req, (*Handler).createInvestment)
}

func (h *Handler) UpdateInvestment(
	ctx context.Context, req *connect.Request[financev1.UpdateInvestmentRequest],
) (*connect.Response[financev1.UpdateInvestmentResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceUpdateInvestmentProcedure, req, (*Handler).updateInvestment)
}

func (h *Handler) SetInvestmentValue(
	ctx context.Context, req *connect.Request[financev1.SetInvestmentValueRequest],
) (*connect.Response[financev1.SetInvestmentValueResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceSetInvestmentValueProcedure, req, (*Handler).setInvestmentValue)
}

func (h *Handler) DeleteInvestment(
	ctx context.Context, req *connect.Request[financev1.DeleteInvestmentRequest],
) (*connect.Response[financev1.DeleteInvestmentResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceDeleteInvestmentProcedure, req, (*Handler).deleteInvestment)
}

func (h *Handler) CreateInstallment(
	ctx context.Context, req *connect.Request[financev1.CreateInstallmentRequest],
) (*connect.Response[financev1.CreateInstallmentResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceCreateInstallmentProcedure, req, (*Handler).createInstallment)
}

func (h *Handler) UpdateInstallment(
	ctx context.Context, req *connect.Request[financev1.UpdateInstallmentRequest],
) (*connect.Response[financev1.UpdateInstallmentResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceUpdateInstallmentProcedure, req, (*Handler).updateInstallment)
}

func (h *Handler) CancelInstallment(
	ctx context.Context, req *connect.Request[financev1.CancelInstallmentRequest],
) (*connect.Response[financev1.CancelInstallmentResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceCancelInstallmentProcedure, req, (*Handler).cancelInstallment)
}

func (h *Handler) DeleteInstallment(
	ctx context.Context, req *connect.Request[financev1.DeleteInstallmentRequest],
) (*connect.Response[financev1.DeleteInstallmentResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceDeleteInstallmentProcedure, req, (*Handler).deleteInstallment)
}

func (h *Handler) CreateSubscription(
	ctx context.Context, req *connect.Request[financev1.CreateSubscriptionRequest],
) (*connect.Response[financev1.CreateSubscriptionResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceCreateSubscriptionProcedure, req, (*Handler).createSubscription)
}

func (h *Handler) UpdateSubscription(
	ctx context.Context, req *connect.Request[financev1.UpdateSubscriptionRequest],
) (*connect.Response[financev1.UpdateSubscriptionResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceUpdateSubscriptionProcedure, req, (*Handler).updateSubscription)
}

func (h *Handler) CancelSubscription(
	ctx context.Context, req *connect.Request[financev1.CancelSubscriptionRequest],
) (*connect.Response[financev1.CancelSubscriptionResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceCancelSubscriptionProcedure, req, (*Handler).cancelSubscription)
}

func (h *Handler) DeleteSubscription(
	ctx context.Context, req *connect.Request[financev1.DeleteSubscriptionRequest],
) (*connect.Response[financev1.DeleteSubscriptionResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceDeleteSubscriptionProcedure, req, (*Handler).deleteSubscription)
}

func (h *Handler) PostSubscriptionOccurrence(
	ctx context.Context, req *connect.Request[financev1.PostSubscriptionOccurrenceRequest],
) (*connect.Response[financev1.PostSubscriptionOccurrenceResponse], error) {
	return once(ctx, h, financev1connect.FinanceServicePostSubscriptionOccurrenceProcedure, req, (*Handler).postSubscriptionOccurrence)
}

func (h *Handler) SkipSubscriptionOccurrence(
	ctx context.Context, req *connect.Request[financev1.SkipSubscriptionOccurrenceRequest],
) (*connect.Response[financev1.SkipSubscriptionOccurrenceResponse], error) {
	return once(ctx, h, financev1connect.FinanceServiceSkipSubscriptionOccurrenceProcedure, req, (*Handler).skipSubscriptionOccurrence)
}
