import type { Action, TriggerType } from "../../../../domain/types/Automation";
import { mockActionTemplates } from "../data/mockData";

/** The actions the trigger offers; the server refuses to save any other. */
export function actionsOfferedBy(actions: Action[], triggerType: TriggerType): Action[] {
  return actions.filter((action) => {
    const template = mockActionTemplates.find((t) => t.type === action.type);
    return !template?.compatibleTriggers || template.compatibleTriggers.includes(triggerType);
  });
}
