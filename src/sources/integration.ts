import type { DataType } from '../core/data-permissions';
import type { PromptFormat } from '../core/prompt';
import type { BriefItem, Source, SourceConfig } from '../core/types';

export interface SourceLocalState {
  includeItem: (item: BriefItem) => boolean;
  isCurrent: () => boolean;
}

/** Everything the brief and integration picker need from a source module. */
export interface SourceIntegration<C extends SourceConfig = SourceConfig> extends Source<C> {
  /** The source appears under its connection flow in the integration picker. */
  requiresConnection?: true;
  promptFormat?: PromptFormat;
  loadLocalState?: () => Promise<SourceLocalState>;
  dataPermissions: {
    /** Data sent to the source service itself. Account sign-in grants its own permissions. */
    collect: readonly DataType[];
    /** Extra categories sent to the model when this source uses full sharing. */
    modelWhenFull: readonly DataType[];
  };
}
