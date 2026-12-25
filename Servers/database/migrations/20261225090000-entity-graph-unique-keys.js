"use strict";

/**
 * One entity graph note per user and entity, and one set of gap rules per user,
 * in each organization. The upserts name these columns, so they need the unique
 * indexes. Of duplicate rows the newest is kept.
 */
const KEYS = [
  {
    table: "entity_graph_annotations",
    index: "entity_graph_annotations_owner_entity_key",
    columns: "organization_id, user_id, entity_type, entity_id",
  },
  {
    table: "entity_graph_gap_rules",
    index: "entity_graph_gap_rules_owner_key",
    columns: "organization_id, user_id",
  },
];

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      for (const { table, index, columns } of KEYS) {
        // A row with a NULL key column is never a duplicate for the index.
        const notNull = columns
          .split(", ")
          .map((column) => `${column} IS NOT NULL`)
          .join(" AND ");
        await queryInterface.sequelize.query(
          `DELETE FROM verifywise.${table} WHERE id IN (
             SELECT id FROM (
               SELECT id, row_number() OVER (
                        PARTITION BY ${columns} ORDER BY updated_at DESC NULLS LAST, id DESC
                      ) AS position
                 FROM verifywise.${table}
                WHERE ${notNull}
             ) ranked WHERE position > 1
           );`,
          { transaction },
        );
        await queryInterface.sequelize.query(
          `CREATE UNIQUE INDEX IF NOT EXISTS ${index} ON verifywise.${table} (${columns});`,
          { transaction },
        );
      }
    });
  },

  async down(queryInterface) {
    for (const { index } of KEYS) {
      await queryInterface.sequelize.query(`DROP INDEX IF EXISTS verifywise.${index};`);
    }
  },
};
