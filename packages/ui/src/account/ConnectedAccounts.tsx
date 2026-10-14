import { View } from "react-native";

import { IconButton } from "../actions/IconButton.tsx";
import { ErrorText } from "../chrome/ErrorText.tsx";
import { Card } from "../data/Card.tsx";
import { ListRow } from "../data/ListRow.tsx";
import { Loading } from "../data/Loading.tsx";
import { EmptyState, ErrorState } from "../data/States.tsx";
import { Stack } from "../layout/Box.tsx";
import { Dialog } from "../overlays/Dialog.tsx";

export interface ConnectedAccountView {
  id: string;
  provider: string;
  account: string;
  linked?: string;
}

export interface ConnectedAccountsStrings {
  emptyTitle: string;
  emptyBody: string;
  loadFailed: string;
  unlink: string;
  unlinkConfirm: string;
  cancel: string;
  retry?: string;
}

export type ConnectedAccountsStatus = "loading" | "error" | "empty" | "ready";

export interface ConnectedAccountsProps {
  strings: ConnectedAccountsStrings;
  status: ConnectedAccountsStatus;
  rows: readonly ConnectedAccountView[];
  confirming: ConnectedAccountView | null;
  onAsk: (row: ConnectedAccountView) => void;
  onDismiss: () => void;
  onConfirm: () => void;
  loadError?: string | null;
  unlinkError?: string | null;
  unlinkBusy?: boolean;
  onRetry?: () => void;
  testID?: string;
}

export function ConnectedAccounts({
  strings,
  status,
  rows,
  confirming,
  onAsk,
  onDismiss,
  onConfirm,
  loadError,
  unlinkError,
  unlinkBusy = false,
  onRetry,
  testID,
}: ConnectedAccountsProps) {
  return (
    <Stack gap="md" testID={testID}>
      {unlinkError ? <ErrorText>{unlinkError}</ErrorText> : null}
      {status === "loading" ? <Loading /> : null}
      {status === "error" ? <ErrorState title={strings.loadFailed} body={loadError && loadError !== strings.loadFailed ? loadError : undefined} onRetry={onRetry} retryLabel={strings.retry} /> : null}
      {status === "empty" ? <EmptyState icon="users" title={strings.emptyTitle} body={strings.emptyBody} /> : null}
      {status === "ready"
        ? rows.map((row) => (
            <Card key={row.id} padding="none">
              <ListRow
                title={row.provider}
                subtitle={row.account}
                meta={row.linked}
                trailing={
                  <View>
                    <IconButton
                      icon="trash"
                      label={`${strings.unlink}: ${row.provider}, ${row.account}`}
                      background="neutral"
                      disabled={unlinkBusy}
                      onPress={() => onAsk(row)}
                      testID={testID ? `${testID}-unlink-${row.id}` : undefined}
                    />
                  </View>
                }
              />
            </Card>
          ))
        : null}
      <Dialog
        visible={confirming !== null}
        title={strings.unlinkConfirm}
        message={confirming ? [`${confirming.provider}, ${confirming.account}`, unlinkError ?? ""].filter((part) => part !== "").join("\n\n") : undefined}
        confirmLabel={strings.unlink}
        cancelLabel={strings.cancel}
        tone="danger"
        busy={unlinkBusy}
        onConfirm={onConfirm}
        onCancel={onDismiss}
        testID={testID ? `${testID}-confirm` : undefined}
      />
    </Stack>
  );
}
