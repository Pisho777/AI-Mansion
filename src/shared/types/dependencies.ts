/** Dependencies page: tools the mansion can use that are not shipped with the app. */

export type DependencyCategory = 'video' | 'imagem' | 'audio' | 'base';

/**
 * winget: installed by the Windows package manager from the publisher's own package.
 * kit: the app's own script downloads it in a visible window.
 * page: only the official page, the user installs it.
 */
export type DependencyInstallKind = 'winget' | 'kit' | 'page';

export interface DependencyStatus {
  id: string;
  name: string;
  category: DependencyCategory;
  purpose: string;
  license: string;
  /** Plain-language download size or hardware need */
  needs: string;
  officialUrl: string;
  install: DependencyInstallKind;
  /** Ids that must be installed first */
  requires: string[];
  installed: boolean;
  path?: string;
}

export interface WorkspaceLocationInfo {
  workspaceRoot: string;
  libraryDir: string;
  channelWorkspacesRoot: string;
  programsDir: string;
  libraryItems: number;
}

export interface WorkspaceMoveResult {
  moved: boolean;
  files?: number;
  from?: string;
  to?: string;
}
