package parser

type Direction string

const (
	DirectionDebit  Direction = "debit"
	DirectionCredit Direction = "credit"
)

type Money struct {
	AmountMinor int64  `json:"amount_minor"`
	Currency    string `json:"currency_code"`
}

type ParsedAmount struct {
	Money      Money      `json:"money"`
	Direction  Direction  `json:"direction"`
	Confidence float64    `json:"confidence"`
}

type ParsedNotification struct {
	Amount        *ParsedAmount `json:"amount"`
	Merchant      string        `json:"merchant"`
	CardHint      string        `json:"card_hint"`
	Balance       *Money        `json:"balance"`
	OccurredAt    string        `json:"occurred_at"`
	ParserID      string        `json:"parser_id"`
	RawText       string        `json:"raw_text"`
}

type Parser interface {
	ID() string
	Parse(text string) (*ParsedNotification, error)
}