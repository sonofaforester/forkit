import { addDays } from './dates.ts';
import type { PlanEntry, PrepReminder } from './model.ts';

export const maxPrepDays = 31;

export type ScheduledPrepReminder = {
  key: string;
  mealId: string;
  mealVersion: number;
  mealTitle: string;
  mealDay: string;
  day: string;
  reminder: PrepReminder;
};

export function prepReminderKey(mealId: string, reminderId: string) {
  return `${mealId.toLowerCase()}/${reminderId.toLowerCase()}`;
}

type PrepMeal = Pick<PlanEntry, 'id' | 'title' | 'day' | 'version' | 'kind'> & { recipe?: { prepReminders?: PrepReminder[] } };

export function scheduledPrepReminders(plan: PrepMeal[], hidden: string[] = []): ScheduledPrepReminder[] {
  const excluded = new Set(hidden);
  return plan.flatMap((meal) => meal.kind === 'recipe' ? (meal.recipe?.prepReminders ?? []).flatMap((reminder) => {
    const key = prepReminderKey(meal.id, reminder.id);
    return excluded.has(key) ? [] : [{ key, mealId: meal.id, mealVersion: meal.version, mealTitle: meal.title, mealDay: meal.day,
      day: addDays(meal.day, -reminder.daysBefore), reminder }];
  }) : []);
}
