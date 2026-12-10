export const reader = {
  score: 72,
  takeaway: "Diffusion smooths an initial density.",
  followed: "The conservation law and boundary conditions.",
  sections: 4,
  lost_section: 3,
  lost_name: "Method",
  lost_at: "The spectral expansion needs motivation.",
  missing: ["Fourier series"],
  minutes: 30,
};
export const editor = {
  readability: 84,
  elegance: 8,
  human: 9,
  structure: 8,
  clarity: 9,
  definitions: 8,
  summary: "The exposition motivates the method before the details.",
  best: "Section 1 gives a clear intuition.",
  worst: "Section 3 assumes spectral methods.",
  issues: [
    {
      where: "Section 3",
      problem: "Notation arrives abruptly.",
      fix: "Define each coefficient first.",
    },
  ],
  jargon: ["Fourier modes"],
};
export const reviewer = {
  title: "Synthetic diffusion paper",
  field: "Physics",
  subfield: "Diffusion",
  summary:
    "The paper solves a diffusion equation and compares the solution with a numerical scheme.",
  soundness: 8,
  evidence: 7,
  novelty: 6,
  science_score: 76,
  verdict: "minor revision",
  strengths: ["Clear assumptions", "Conserved mass", "Reproducible method"],
  concerns: ["Few benchmarks", "No error bound", "Limited novelty"],
};
export const topics = [
  {
    title: "Conservation laws",
    why: "The equation follows from conserved mass.",
  },
  { title: "Fourier series", why: "The solution uses eigenmodes." },
  {
    title: "Numerical diffusion",
    why: "The comparison uses a discrete scheme.",
  },
];
export const lesson =
  "**Background**\n\nDiffusion describes how a conserved density becomes smoother over time. A Fourier mode is a sinusoidal component of a spatial profile. Consider a density with one small wave: the diffusion equation predicts that its amplitude decays exponentially while the average density stays fixed. The wave number k measures spatial frequency, and the diffusion constant D sets how quickly the mode decays. Define these quantities before using a spectral expansion.\n\n".repeat(
    4,
  ) +
  "Where you'll meet it: the eigenmode solution in Section 3.\n\nTo go further: a standard mathematical methods textbook chapter on Fourier series.";
export const paper =
  "Synthetic diffusion paper\n1. Introduction\n" +
  "We study diffusion of a conserved density on a periodic interval. The initial density is smooth and the diffusion constant is positive. We solve the diffusion equation through Fourier modes and compare with a finite difference approximation. Mass is conserved and nonconstant modes decay. ".repeat(
    5,
  ) +
  "\n2. Model\n3. Method\n4. Results";
export function responseFor(input) {
  if (input.startsWith("You plan")) return JSON.stringify({ topics });
  if (input.startsWith("You are a gifted")) return lesson;
  if (input.startsWith("You are the handling")) return JSON.stringify(editor);
  if (input.startsWith("You are a rigorous")) return JSON.stringify(reviewer);
  const score = input.startsWith("You are a senior researcher")
    ? 92
    : input.startsWith("You are an assistant professor")
      ? 83
      : 72;
  return JSON.stringify({ ...reader, score });
}
