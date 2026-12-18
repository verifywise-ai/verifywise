/**
 * Related requirements: how the requirements of a bundled framework relate to
 * those of other frameworks. Shown in the Cross mappings tab of a requirement's
 * drawer, the same for every organization; nothing is stored per organization.
 *
 * Mappings are written per group (an L1 item, such as an OSFI E-23
 * principle) and apply to every requirement in it. A requirement is matched
 * to its group by the code its title starts with ("2.1.4 ..." → the group
 * holding the item whose title starts with "2.1.4"), so a later wording
 * change to a title keeps its mappings.
 */
import { getStructureById } from "./index";
import { OSFI_E23_RELATED } from "./OSFI-E-23/osfi-e23.related";

export type RelationStrength = "direct" | "partial";

/** A requirement of another framework, as VerifyWise names it. */
export interface RelatedTarget {
  framework: string;
  code: string;
  title: string;
}

export interface RelatedRequirement extends RelatedTarget {
  strength: RelationStrength;
  /** Why the two relate, in one sentence. */
  rationale: string;
}

export interface GroupRelations {
  /** The start of the group's (L1) title, such as "Principle 2.1". */
  group: string;
  related: RelatedRequirement[];
}

export interface RequirementRelations {
  /** The full title of the group the mappings were written for. */
  group: string;
  items: RelatedRequirement[];
}

const RELATED_BY_FRAMEWORK: Record<number, GroupRelations[]> = {
  26: OSFI_E23_RELATED,
};

/** The code a requirement title starts with: "2.1.4", "A.1". */
export function requirementCode(title: string): string | null {
  const match = /^\s*([A-Z]?\d*(?:\.\d+)+)\s/.exec(title);
  return match ? match[1] : null;
}

type Index = Map<string, RequirementRelations>;
const indexes = new Map<number, Index | null>();

function buildIndex(frameworkId: number): Index | null {
  const relations = RELATED_BY_FRAMEWORK[frameworkId];
  const structure = getStructureById(frameworkId);
  if (!relations || !structure) return null;
  const index: Index = new Map();
  for (const group of structure.seed.structure) {
    const mapping = relations.find((r) => group.title.startsWith(r.group));
    if (!mapping) continue;
    for (const item of group.items ?? []) {
      const code = requirementCode(item.title);
      if (code) index.set(code, { group: group.title, items: mapping.related });
    }
  }
  return index;
}

/** The related requirements of a requirement, by its title; null when none are known. */
export function relatedRequirementsFor(
  frameworkId: number,
  title: unknown,
): RequirementRelations | null {
  if (typeof title !== "string") return null;
  if (!indexes.has(frameworkId)) indexes.set(frameworkId, buildIndex(frameworkId));
  const code = requirementCode(title);
  return (code && indexes.get(frameworkId)?.get(code)) || null;
}

/** Frameworks that have related requirements, for tests. */
export function frameworksWithRelations(): number[] {
  return Object.keys(RELATED_BY_FRAMEWORK).map(Number);
}

export function relationsOf(frameworkId: number): GroupRelations[] {
  return RELATED_BY_FRAMEWORK[frameworkId] ?? [];
}
