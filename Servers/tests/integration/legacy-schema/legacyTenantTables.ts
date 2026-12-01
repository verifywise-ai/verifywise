import { sequelize } from "../../../database/db";

/**
 * The legacy tenant tables (topics / subtopics / questions / controlcategories
 * / controls / subcontrols) were created by the pre-squash initial-setup
 * migration (20250319225827-initial-setup.js, removed from the migration
 * chain when the migrations were consolidated). Production databases that ran
 * the old chain still have them, and endpoints (getAnswers, calculateProgress
 * etc.) still query them, but a fresh migration run does not create them.
 * Tests that exercise those endpoints recreate the current column set here
 * (TEXT in place of the enum types, which the read/write queries never cast
 * to).
 */
export async function ensureLegacyTenantTables(): Promise<void> {
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS verifywise.topics (
      id SERIAL PRIMARY KEY,
      organization_id INTEGER NOT NULL,
      assessment_id INTEGER NOT NULL REFERENCES verifywise.assessments(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      order_no INTEGER,
      is_demo BOOLEAN DEFAULT false,
      created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT now(),
      updated_at TIMESTAMP WITHOUT TIME ZONE
    );
    CREATE TABLE IF NOT EXISTS verifywise.subtopics (
      id SERIAL PRIMARY KEY,
      organization_id INTEGER NOT NULL,
      topic_id INTEGER NOT NULL REFERENCES verifywise.topics(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      order_no INTEGER,
      is_demo BOOLEAN DEFAULT false,
      created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT now(),
      updated_at TIMESTAMP WITHOUT TIME ZONE
    );
    CREATE TABLE IF NOT EXISTS verifywise.questions (
      id SERIAL PRIMARY KEY,
      organization_id INTEGER NOT NULL,
      subtopic_id INTEGER NOT NULL REFERENCES verifywise.subtopics(id) ON DELETE CASCADE,
      question TEXT NOT NULL,
      hint TEXT,
      priority_level TEXT,
      answer_type VARCHAR(255),
      input_type VARCHAR(255),
      evidence_required BOOLEAN DEFAULT false,
      is_required BOOLEAN DEFAULT false,
      dropdown_options TEXT[],
      answer TEXT,
      order_no INTEGER,
      status TEXT,
      is_demo BOOLEAN DEFAULT false,
      created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT now(),
      updated_at TIMESTAMP WITHOUT TIME ZONE
    );
    CREATE INDEX IF NOT EXISTS idx_topics_assessment_id ON verifywise.topics(assessment_id);
    CREATE INDEX IF NOT EXISTS idx_subtopics_topic_id ON verifywise.subtopics(topic_id);
    CREATE INDEX IF NOT EXISTS idx_questions_subtopic_id ON verifywise.questions(subtopic_id);
    CREATE TABLE IF NOT EXISTS verifywise.controlcategories (
      id SERIAL PRIMARY KEY,
      organization_id INTEGER NOT NULL,
      project_id INTEGER NOT NULL,
      title TEXT,
      order_no INTEGER,
      is_demo BOOLEAN DEFAULT false,
      created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT now(),
      updated_at TIMESTAMP WITHOUT TIME ZONE
    );
    CREATE TABLE IF NOT EXISTS verifywise.controls (
      id SERIAL PRIMARY KEY,
      organization_id INTEGER NOT NULL,
      control_category_id INTEGER NOT NULL REFERENCES verifywise.controlcategories(id) ON DELETE CASCADE,
      title TEXT,
      order_no INTEGER,
      is_demo BOOLEAN DEFAULT false,
      created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT now(),
      updated_at TIMESTAMP WITHOUT TIME ZONE
    );
    CREATE TABLE IF NOT EXISTS verifywise.subcontrols (
      id SERIAL PRIMARY KEY,
      organization_id INTEGER NOT NULL,
      control_id INTEGER NOT NULL REFERENCES verifywise.controls(id) ON DELETE CASCADE,
      title TEXT,
      status TEXT,
      order_no INTEGER,
      is_demo BOOLEAN DEFAULT false,
      created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT now(),
      updated_at TIMESTAMP WITHOUT TIME ZONE
    );
    CREATE INDEX IF NOT EXISTS idx_controlcategories_project_id ON verifywise.controlcategories(project_id);
    CREATE INDEX IF NOT EXISTS idx_controls_control_category_id ON verifywise.controls(control_category_id);
    CREATE INDEX IF NOT EXISTS idx_subcontrols_control_id ON verifywise.subcontrols(control_id);
  `);
}

export async function dropLegacyTenantTables(): Promise<void> {
  await sequelize.query(`
    DROP TABLE IF EXISTS verifywise.subcontrols;
    DROP TABLE IF EXISTS verifywise.controls;
    DROP TABLE IF EXISTS verifywise.controlcategories;
    DROP TABLE IF EXISTS verifywise.questions;
    DROP TABLE IF EXISTS verifywise.subtopics;
    DROP TABLE IF EXISTS verifywise.topics;
  `);
}

/**
 * cleanupDatabase() does not know the recreated legacy tables; truncate them
 * between tests so rows never leak across test files (their ids collide with
 * RESTART IDENTITY sequences of the real tables).
 */
export async function cleanupLegacyTenantTables(): Promise<void> {
  await sequelize.query(`
    TRUNCATE TABLE
      verifywise.subcontrols,
      verifywise.controls,
      verifywise.controlcategories,
      verifywise.questions,
      verifywise.subtopics,
      verifywise.topics
    RESTART IDENTITY CASCADE
  `);
}
