package handler

import (
	"context"
	"testing"
	"time"

	"connectrpc.com/connect"

	fmauth "github.com/nnc/family-manager/libs/go/auth"
	financev1 "github.com/nnc/family-manager/sdk/go/finance/v1"
)

func ctxIn(user, locale string) context.Context {
	return fmauth.WithClaims(context.Background(),
		&fmauth.Claims{UserID: user, FamilyID: testFamily, Locale: locale})
}

func TestDefaultCategoriesFollowTheCreatorsLanguage(t *testing.T) {
	for locale, want := range map[string][2]string{
		"en-GB": {"Food", "Groceries"},
		"uk":    {"Їжа", "Продукти"},
		"de":    {"Їжа", "Продукти"},
		"":      {"Їжа", "Продукти"},
	} {
		t.Run(locale, func(t *testing.T) {
			store := newFakeStore()
			h := New(Options{Queries: store, Tx: store, Now: func() time.Time { return testNow }})

			resp, err := h.BootstrapHousehold(ctxIn(sergiy, locale), connect.NewRequest(&financev1.BootstrapHouseholdRequest{
				BaseCurrencyCode: "UAH", Timezone: "Europe/Kyiv", SeedDefaultTaxonomy: true,
			}))
			if err != nil {
				t.Fatalf("BootstrapHousehold: %v", err)
			}

			names := map[string]bool{}
			for _, g := range resp.Msg.Groups {
				names[g.Name] = true
			}
			for _, c := range resp.Msg.Categories {
				names[c.Name] = true
			}
			if !names[want[0]] || !names[want[1]] {
				t.Errorf("names = %v, want %v", names, want)
			}
		})
	}
}

func TestEveryDefaultNameHasBothLanguages(t *testing.T) {
	for _, g := range append(append([]defaultGroup{}, defaultTaxonomy...), defaultIncomeTaxonomy...) {
		names := []localized{g.name}
		for _, c := range g.categories {
			names = append(names, c.name)
		}
		for _, n := range names {
			if n.uk == "" || n.en == "" {
				t.Errorf("incomplete name %+v", n)
			}
		}
	}
}
