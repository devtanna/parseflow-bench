// Starter list of local vision models, served through Ollama.
// Tags and download sizes checked against ollama.com/library on 2026-12-18.

export type ModelInfo = {
  id: string; // Ollama tag
  name: string;
  family: "Gemma" | "Qwen" | "OCR specialist";
  size: string; // download size
  note: string;
  prompt?: string; // model-specific prompt; default prompt otherwise
};

export const STARTER_MODELS: ModelInfo[] = [
  { id: "gemma4:e4b", name: "Gemma 4 E4B", family: "Gemma", size: "6.6 GB", note: "Small, fast multimodal" },
  { id: "qwen2.5vl:7b", name: "Qwen 2.5 VL 7B", family: "Qwen", size: "6.0 GB", note: "Proven OCR baseline" },
  { id: "gemma4:e2b", name: "Gemma 4 E2B", family: "Gemma", size: "4.6 GB", note: "Smallest Gemma 4" },
  { id: "gemma4:12b", name: "Gemma 4 12B", family: "Gemma", size: "7.7 GB", note: "Dense mid-size" },
  { id: "gemma4:26b", name: "Gemma 4 26B A4B", family: "Gemma", size: "16 GB", note: "MoE, 4B active" },
  { id: "qwen3-vl:8b", name: "Qwen 3 VL 8B", family: "Qwen", size: "6.2 GB", note: "Strong OCR for its size" },
  { id: "qwen3.5:9b", name: "Qwen 3.5 9B", family: "Qwen", size: "6.6 GB", note: "Natively multimodal" },
  { id: "qwen4:35b-a3b", name: "Qwen 4 35B A3B", family: "Qwen", size: "37 GB", note: "Newest Qwen, MoE, needs ~40 GB RAM" },
  {
    id: "glm-ocr:latest", name: "GLM-OCR 0.9B", family: "OCR specialist", size: "2.7 GB",
    note: "Tops OmniDocBench v1.5", prompt: "Text Recognition:",
  },
  {
    id: "deepseek-ocr:3b", name: "DeepSeek-OCR 3B", family: "OCR specialist", size: "6.7 GB",
    note: "Token-efficient OCR", prompt: "<|grounding|>Convert the document to markdown.",
  },
];

export const DEFAULT_PROMPT = `Convert this document page to Markdown.
- Reproduce every piece of text exactly as printed, in natural reading order. Keep the original language; do not translate.
- Keep numbers, dates, amounts, IDs and punctuation exactly as shown.
- Use Markdown headings for titles and Markdown tables for tables. Use an HTML <table> with colspan/rowspan when cells are merged.
- Do not summarise, explain or add anything. Output only the Markdown.`;

export function modelInfo(id: string): ModelInfo {
  return STARTER_MODELS.find((m) => m.id === id) ?? { id, name: id, family: "Qwen", size: "", note: "custom" };
}
