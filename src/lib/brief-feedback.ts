import type { ModelRequestState } from '../core/pipeline';
import type { BriefResult } from '../core/types';
import { modelErrorMessage } from '../i18n/model-error';
import { textFor } from '../i18n/text';

export interface BriefGenerationFeedback {
  message: string;
  warning?: boolean;
}

export function describeGeneration(
  brief: BriefResult,
  model: { name: string; consent: boolean; request: ModelRequestState; language?: string },
): BriefGenerationFeedback {
  const t = textFor(model.language);
  const noRequest = t('No request sent to {name}.', { name: model.name });
  const sourceError = brief.errors[0];
  if (sourceError && !brief.groups.length) {
    return {
      message: `${noRequest} ${t('Could not read sources.')} ${t(sourceError.label)}: ${t(sourceError.message)}`,
      warning: true,
    };
  }
  if (brief.llmError) {
    const status = {
      skipped: noRequest,
      attempted: t('Tried to reach {name}. No response received.', { name: model.name }),
      responded: t('{name} replied, but the AI summary could not be generated.', { name: model.name }),
    }[model.request];
    return { message: `${status} ${modelErrorMessage(brief.llmError, model.language)}`, warning: true };
  }
  let message: string;
  if (brief.document) {
    message = t('{name} generated the brief.', { name: model.name });
  } else {
    const reason = !model.consent
      ? t('Model sharing is off.')
      : brief.items.length
        ? t('Source privacy kept all collected items local.')
        : t('The sources returned no items to summarize.');
    message = `${noRequest} ${reason}`;
  }
  return sourceError ? { message: `${message} ${t(sourceError.label)}: ${t(sourceError.message)}`, warning: true } : { message };
}
