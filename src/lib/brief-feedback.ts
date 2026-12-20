import type { ModelRequestState } from '../core/pipeline';
import type { BriefResult } from '../core/types';
import { modelErrorMessage } from '../i18n/model-error';

export interface BriefGenerationFeedback {
  message: string;
  warning?: boolean;
}

export function describeGeneration(
  brief: BriefResult,
  model: { name: string; consent: boolean; request: ModelRequestState; language?: string },
): BriefGenerationFeedback {
  const sourceError = brief.errors[0];
  if (sourceError && !brief.groups.length) {
    return {
      message: `No request sent to ${model.name}. Could not read sources. ${sourceError.label}: ${sourceError.message}`,
      warning: true,
    };
  }
  if (brief.llmError) {
    const status = {
      skipped: `No request sent to ${model.name}.`,
      attempted: `Tried to reach ${model.name}. No response received.`,
      responded: `${model.name} replied, but the AI summary could not be generated.`,
    }[model.request];
    return { message: `${status} ${modelErrorMessage(brief.llmError, model.language)}`, warning: true };
  }
  let message: string;
  if (brief.document) {
    message = `${model.name} generated the brief.`;
  } else {
    const reason = !model.consent
      ? 'Model sharing is off.'
      : brief.items.length
        ? 'Source privacy kept all collected items local.'
        : 'The sources returned no items to summarize.';
    message = `No request sent to ${model.name}. ${reason}`;
  }
  return sourceError ? { message: `${message} ${sourceError.label}: ${sourceError.message}`, warning: true } : { message };
}
