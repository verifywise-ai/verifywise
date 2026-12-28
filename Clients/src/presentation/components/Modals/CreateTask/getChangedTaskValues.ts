import type { ICreateTaskFormValues } from "../../../types/interfaces/i.task";

const idSet = (assignees: ICreateTaskFormValues["assignees"]) =>
  [...new Set(assignees.map((user) => Number(user.id)))].sort((a, b) => a - b);

/**
 * The part of an edited task to save: only the fields the user changed. The
 * server refuses some fields by who is asking (due date and priority: creator
 * or admin; assignees: also task.edit), so sending an untouched one would fail
 * the whole save for an assignee.
 *
 * Linked items are always included: the page compares them with the saved
 * links itself. The title stands in when no other field changed, because the
 * server refuses an update without any task field and every person who can
 * open the task may save its title.
 */
export function getChangedTaskValues(
  values: ICreateTaskFormValues,
  loaded: ICreateTaskFormValues,
): Partial<ICreateTaskFormValues> {
  const changed: Partial<ICreateTaskFormValues> = {};
  if (values.title !== loaded.title) changed.title = values.title;
  if (values.description !== loaded.description) changed.description = values.description;
  if (values.priority !== loaded.priority) changed.priority = values.priority;
  if (values.status !== loaded.status) changed.status = values.status;
  if (values.due_date !== loaded.due_date) changed.due_date = values.due_date;
  if (JSON.stringify(values.categories) !== JSON.stringify(loaded.categories)) {
    changed.categories = values.categories;
  }
  if (JSON.stringify(idSet(values.assignees)) !== JSON.stringify(idSet(loaded.assignees))) {
    changed.assignees = values.assignees;
  }
  if (Object.keys(changed).length === 0) changed.title = values.title;
  return { ...changed, entity_links: values.entity_links };
}
