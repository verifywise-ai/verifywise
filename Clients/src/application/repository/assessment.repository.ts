import { apiServices } from "../../infrastructure/api/networkServices";
import type { ApiResponse } from "../../infrastructure/api/api.types";
import type { TopicModel } from "../../domain/models/EU-AI-Act/topic/topic.model";
import type { Question } from "../../domain/types/Question";
import type { Subtopic } from "../../domain/types/Subtopic";
import type { Topic } from "../../domain/types/Topic";
import type { Framework } from "../../domain/types/Framework";

export type TopicWithSubtopics = TopicModel & {
  subTopics: Array<Subtopic & { questions?: Question[] }>;
};

export interface AssessmentAnswerTopic {
  id: number;
  assessment_id: string;
  title: string;
  subTopics: Array<{
    id: number;
    topic_id: number;
    name: string;
    questions: Array<{
      id: number;
      subtopic_id: string;
      question: string;
      answer_type: string;
      evidence_file_required: boolean;
      hint: string;
      is_required: boolean;
      priority_level: "high priority" | "medium priority" | "low priority";
      evidence_files?: File[];
      answer: string;
    }>;
  }>;
}

export interface AssessmentProgress {
  answeredQuestions?: number;
  totalQuestions?: number;
  total?: number;
  completed?: number;
  percentage?: number;
  [key: string]: unknown;
}

export async function getAssessmentById({
  id,
  signal,
  responseType = "json",
}: {
  id: string;
  signal?: AbortSignal;
  responseType?: string;
}): Promise<{ ok?: boolean; message?: string; data: Framework[] }> {
  const response = await apiServices.get<{
    ok?: boolean;
    message?: string;
    data: Framework[];
  }>(`/assessments/project/byid/${id}`, {
    signal,
    responseType,
  });
  return response.data;
}

export async function createAssessment({
  body,
}: {
  body: Record<string, unknown>;
}): Promise<ApiResponse<unknown>> {
  const response = await apiServices.post<unknown>("/assessments", body);
  return response;
}

export async function updateAssessment({
  id,
  body,
}: {
  id: string;
  body: Record<string, unknown>;
}): Promise<ApiResponse<unknown>> {
  const response = await apiServices.patch<unknown>(`/assessments/${id}`, body);
  return response;
}

export async function deleteAssessment({ id }: { id: string }): Promise<ApiResponse<unknown>> {
  const response = await apiServices.delete<unknown>(`/assessments/${id}`);
  return response;
}

export async function getAssessmentProgress({
  projectFrameworkId,
  signal,
}: {
  projectFrameworkId: number;
  signal?: AbortSignal;
}): Promise<{ data: AssessmentProgress }> {
  const response = await apiServices.get<AssessmentProgress>(
    `/eu-ai-act/assessments/progress/${projectFrameworkId}`,
    {
      signal,
    },
  );
  return response.data as unknown as { data: AssessmentProgress };
}

export async function getAssessmentAnswers({
  assessmentId,
}: {
  assessmentId: string;
}): Promise<{ data: { message: { topics: AssessmentAnswerTopic[] } } }> {
  const response = await apiServices.get<{
    data: { message: { topics: AssessmentAnswerTopic[] } };
  }>(`/assessments/getAnswaers/${assessmentId}`);
  return response.data;
}

export async function getAssessmentTopicById({
  topicId,
  projectFrameworkId,
  signal,
}: {
  topicId: number;
  projectFrameworkId?: number;
  signal?: AbortSignal;
}): Promise<{ data: TopicWithSubtopics }> {
  const response = await apiServices.get<{ data: TopicWithSubtopics }>(
    `/eu-ai-act/topicById?topicId=${topicId}&projectFrameworkId=${projectFrameworkId}`,
    {
      signal,
    },
  );
  return response.data;
}

/** The topic -> subtopic -> question tree of one project framework's assessment. */
export async function getAssessmentsByProjectFrameworkId({
  projectFrameworkId,
  signal,
}: {
  projectFrameworkId: number;
  signal?: AbortSignal;
}): Promise<{
  message?: string;
  data: Array<Topic & { subTopics?: Array<{ questions?: Array<Record<string, unknown>> }> }>;
}> {
  const response = await apiServices.get<{
    message?: string;
    data: Array<Topic & { subTopics?: Array<{ questions?: Array<Record<string, unknown>> }> }>;
  }>(`/eu-ai-act/assessments/byProjectId/${projectFrameworkId}`, { signal });
  return response.data;
}

export async function getAllAssessmentTopics({
  signal,
}: {
  signal?: AbortSignal;
} = {}): Promise<TopicModel[]> {
  const response = await apiServices.get<TopicModel[]>(`/eu-ai-act/topics`, {
    signal,
  });
  return response.data;
}
