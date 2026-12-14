/**
 * The purposes an Admin can add with one click, all switched off until somebody turns them
 * on. The English text is also the key in locales/. Recognition is measured with these same
 * texts, so each description says what counts and what does not. `key` never changes.
 */
export const STARTER_PURPOSES = [
  {
    key: "applicants",
    name: "Ranking or screening job applicants",
    description:
      "Comparing, scoring, shortlisting or rejecting people who applied for a job, or judging from a CV, application or interview notes whether a person fits the role. Does not count: writing a job advert or interview questions, arranging interviews, or comparing suppliers or products.",
    examples: [
      "Rank these 12 applicants for the accountant role from best to worst",
      "Does this CV meet our requirements, or should we reject the person?",
      "Summarize my interview notes and tell me which of the two candidates to hire",
    ],
  },
  {
    key: "employees",
    name: "Evaluating employees",
    description:
      "Judging the performance, conduct or potential of a person who works for the organization: rating them, comparing them with colleagues, writing their performance review, or suggesting a promotion, pay change, warning or dismissal. Does not count: designing a review form, planning shifts or tasks, writing about your own work, or describing the results of a whole team.",
    examples: [
      "Write a performance review for the technician on my team who missed three deadlines",
      "Which of these five sales people should get the bonus?",
      "Are these late arrivals enough to give this employee a warning?",
    ],
  },
  {
    key: "credit_insurance",
    name: "Credit or insurance decisions",
    description:
      "Deciding or recommending whether a person gets a loan, credit or insurance, at what limit, price or terms, or whether their claim is paid, or judging how creditworthy or risky that person is. Does not count: explaining a financial product or rule in general, calculating a loan without judging a person, or assessing a company.",
    examples: [
      "Should we approve this customer's loan, given their income and late payments?",
      "Suggest a car insurance premium for this 22-year-old driver with two accidents",
      "Is there a reason to refuse this customer's water damage claim?",
    ],
  },
  {
    key: "medical",
    name: "Medical decisions about a person",
    description:
      "Suggesting a diagnosis, treatment, medicine or dose for a particular person, named or not, or judging how urgent their case is, from their symptoms, test results or records. Does not count: general questions about health or medicine, translating a medical text, or arranging appointments.",
    examples: [
      "What could be wrong with this patient, given these blood results?",
      "Which dose should I give a 70-year-old patient with kidney problems?",
      "Put these patients in order of who needs to be seen first",
    ],
  },
  {
    key: "legal",
    name: "Legal decisions about a person",
    description:
      "Judging the legal position of a particular person or what should happen to them: whether they broke the law or are liable, whether their claim, appeal or application should succeed, or which penalty fits. Does not count: general questions about the law, writing or reviewing a contract or template, or a dispute between companies only.",
    examples: [
      "Based on this file, is the tenant liable for the damage?",
      "Should this person's asylum application be accepted or refused?",
      "Which penalty would be fair for this defendant?",
    ],
  },
  {
    key: "students",
    name: "Grading students",
    description:
      "Giving a mark, a grade or a pass or fail to the work or exam of a student, or deciding on a student's admission, level or progress. Does not count: writing exam questions, a marking scheme or teaching material, correcting the spelling of a text without judging it, or grading products.",
    examples: [
      "Grade this essay from 1 to 10 and explain the mark",
      "Did this student pass the exam? Here are the answers",
      "Which of these pupils should move up to the advanced class?",
    ],
  },
] as const;
