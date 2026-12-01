import { sequelize } from "../../../database/db";

/**
 * The generic assessment tables (topics / subtopics / questions) were created
 * by the pre-squash initial-setup migration (20250319225827-initial-setup.js,
 * removed from the migration chain when the migrations were consolidated).
 * Production databases that ran the old chain still have them, and the
 * assessment endpoints (getAnswers etc.) still query them, but a fresh
 * migration run does not create them. Tests that exercise those endpoints
 * recreate the current column set here (TEXT in place of the enum types,
 * which the read/write queries never cast to).
 */
export async function ensureLegacyAssessmentTables(): Promise<void> {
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
  `);
}

export async function dropLegacyAssessmentTables(): Promise<void> {
  await sequelize.query(`
    DROP TABLE IF EXISTS verifywise.questions;
    DROP TABLE IF EXISTS verifywise.subtopics;
    DROP TABLE IF EXISTS verifywise.topics;
  `);
}
