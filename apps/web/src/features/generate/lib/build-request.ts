import type { FormState, GenerateRequestBody } from "../types/generate";
import { resolvePlacement } from "./placement";

/**
 * An encoded vibe. Built once at the start of the batch and reused for every
 * image.
 */
export type EncodedVibe = { encoded: string; strength: number };

/** V4 and up can send characters[]; V5 kept the same prompt structure. */
export function supportsCharacters(model: string) {
  return (
    model.startsWith("nai-diffusion-4") || model.startsWith("nai-diffusion-5")
  );
}

/** Only V4.5-series models can use precise reference (director reference). */
export function supportsReferences(model: string) {
  return model.startsWith("nai-diffusion-4-5");
}

/** V5 does not support vibe transfer yet; every earlier model does. */
export function supportsVibes(model: string) {
  return !model.startsWith("nai-diffusion-5");
}

/** Only V5 models understand the transparency parameters. */
export function supportsTransparency(model: string) {
  return model.startsWith("nai-diffusion-5");
}

/**
 * The model a run really uses. V5 Curated has no inpainting model, so the
 * server sends its infills to V4.5 Curated, and the request has to keep to
 * what that one takes.
 */
function runModel(form: FormState) {
  return form.inpaint && form.model === "nai-diffusion-5-curated"
    ? "nai-diffusion-4-5-curated"
    : form.model;
}

/** V5 has no noise schedule; the official app drops the field for it. */
export function supportsNoiseSchedule(model: string) {
  return !model.startsWith("nai-diffusion-5");
}

/** Variety+ (skip_cfg_above_sigma) is not offered on V5. */
export function supportsVarietyBoost(model: string) {
  return !model.startsWith("nai-diffusion-5");
}

/** Whether the model can take reference images at all (vibe or precise). */
export function supportsReferenceImages(model: string) {
  return supportsVibes(model) || supportsReferences(model);
}

/**
 * The caption NovelAI receives for one character.
 *
 * The subject word goes first, the way the official app writes it. V4 reads
 * each character caption on its own, and a caption that is only attributes has
 * no subject to hang them on — with several characters they end up on one body.
 */
function characterCaption(gender: string | null, prompt: string) {
  return [gender ?? "", prompt]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(", ");
}

/**
 * The official V5 frontend prepares the Text: block (text rendering) from
 * "quoted" prompt text; V4.5 needs the block written by hand. A hand-written
 * block turns the automation off — that is the official behavior too.
 */
function withAutoTextBlock(prompt: string, model: string) {
  if (!model.startsWith("nai-diffusion-5")) return prompt;
  if (/(?:^|\n)Text:/.test(prompt)) return prompt;
  const texts = [...prompt.matchAll(/"([^"\n]+)"/g)]
    .map((match) => (match[1] ?? "").trim())
    .filter(Boolean);
  if (texts.length === 0) return prompt;
  // Multiple pieces of text are separated by an empty line, per the docs.
  return `${prompt}\nText: ${texts.join("\n\n")}`;
}

function parseSeed(value: string) {
  const trimmed = value.trim();
  // An empty field means "random". Number("") is 0, so without this guard we
  // would send seed 0 as a fixed value, and the saved metadata would record seed
  // 0 and lose reproducibility.
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : null;
}

type BuildOptions = {
  batchId: string;
  index: number;
  encodedVibes: EncodedVibe[];
  /** Set only in alternate mode, where one request covers the whole batch. */
  nSamples?: number;
};

/**
 * Converts the form state into a request for a single image. For multiple
 * images, call with a different index each time. When the seed is fixed, it is
 * offset by index so the same batch still produces different pictures.
 */
export function buildGenerateRequest(
  form: FormState,
  { batchId, index, encodedVibes, nSamples }: BuildOptions
): GenerateRequestBody {
  const baseSeed = parseSeed(form.seed);
  const characters = supportsCharacters(form.model)
    ? form.characters
        .filter((character) => character.enabled && character.prompt.trim())
        .map((character) => ({
          prompt: characterCaption(character.gender, character.prompt),
          ...(character.negativePrompt.trim()
            ? { negative_prompt: character.negativePrompt.trim() }
            : {}),
          // Don't send it when no position is set (sending it turns on
          // use_coords). A free point snaps to its grid cell for models that
          // only know the grid.
          ...(character.position
            ? { position: resolvePlacement(character.position, runModel(form)) }
            : {}),
        }))
    : undefined;

  // Vibe and precise reference can't be combined, so include only one depending
  // on the mode.
  const useVibes =
    form.referenceMode === "vibe" &&
    encodedVibes.length > 0 &&
    supportsVibes(form.model);
  const useReferences =
    form.referenceMode === "reference" &&
    form.references.length > 0 &&
    supportsReferences(form.model);

  return {
    prompt: withAutoTextBlock(form.prompt.trim(), form.model),
    ...(form.negativePrompt.trim()
      ? { negative_prompt: form.negativePrompt.trim() }
      : {}),
    model: form.model,
    size: form.size,
    sampler: form.sampler,
    // The panel hides these on a model without them, but the form still holds
    // a value, so the request leaves them out on the same condition.
    ...(supportsNoiseSchedule(form.model)
      ? { noise_schedule: form.noiseSchedule }
      : {}),
    uc_preset: form.ucPreset,
    steps: form.steps,
    scale: form.scale,
    cfg_rescale: form.cfgRescale,
    ...(baseSeed === null ? {} : { seed: baseSeed + index }),
    quality: form.quality,
    ...(supportsVarietyBoost(form.model)
      ? { variety_boost: form.varietyBoost }
      : {}),
    // One switch drives both fields. straight_alpha only picks how the alpha
    // channel is written (straight is the official app's default), and without
    // the background tag that channel is opaque anyway, so the two travel
    // together.
    ...(form.transparentBackground && supportsTransparency(runModel(form))
      ? { straight_alpha: true, tag_hint_transparent_background: true }
      : {}),
    image_format: "png",
    batch_id: batchId,
    index,
    ...(nSamples === undefined ? {} : { n_samples: nSamples }),
    ...(characters && characters.length > 0 ? { characters } : {}),
    // One or the other. A mask means the run is an infill, which NovelAI does
    // with a different model, so sending both would be rejected downstream.
    ...(form.inpaint
      ? {
          inpaint: {
            image: form.inpaint.imageBase64,
            mask: form.inpaint.maskBase64,
            strength: form.inpaint.strength,
          },
        }
      : form.i2i
        ? {
            i2i: {
              image: form.i2i.imageBase64,
              strength: form.i2i.strength,
              noise: form.i2i.noise,
            },
          }
        : {}),
    ...(useVibes
      ? {
          controlnet: {
            images: encodedVibes.map((vibe) => ({
              encoded: vibe.encoded,
              strength: vibe.strength,
            })),
          },
        }
      : {}),
    ...(useReferences
      ? {
          character_references: form.references.map((reference) => ({
            image: reference.imageBase64,
            type: reference.referenceType,
            strength: reference.strength,
            fidelity: reference.fidelity,
          })),
        }
      : {}),
  };
}
