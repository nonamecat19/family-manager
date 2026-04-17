const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const INVALID_ARGUMENT = 3;
const NOT_FOUND = 5;

export function isTaskId(id: string | undefined): id is string {
  return typeof id === "string" && UUID.test(id);
}

export function queryableTaskId(id: string | undefined): string {
  return isTaskId(id) ? id : "";
}

export function isMissingTask(input: { id: string | undefined; errorCode: number | undefined }): boolean {
  if (!isTaskId(input.id)) return true;
  return input.errorCode === NOT_FOUND || input.errorCode === INVALID_ARGUMENT;
}
