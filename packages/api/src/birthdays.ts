import type { Birthday } from "@fm/sdk/tasks/v1/tasks_pb";

export type BirthdayAgeFields = Pick<Birthday, "year" | "turningAge">;

export function birthdayAge(birthday: BirthdayAgeFields): number | undefined {
  return birthday.year === 0 ? undefined : birthday.turningAge;
}

export function shouldDisplayBirthdayAge(birthday: BirthdayAgeFields): boolean {
  return birthday.year !== 0;
}
