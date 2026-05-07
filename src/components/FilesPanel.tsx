import { FileTree } from "./FileTree";
import { DragHandle } from "./PanelLayout";
import type { Project } from "../types";

interface Props {
  project: Project;
  selectedPath: string | null;
  onSelectFile: (path: string) => void;
}

export function FilesPanel({ project, selectedPath, onSelectFile }: Props) {
  return (
    <div className="files-panel">
      <div className="files-panel-header">
        <DragHandle panelId="files" />
        <span>Files</span>
      </div>
      <div className="files-panel-body">
        <FileTree
          projectId={project.id}
          rootPath={project.cwd}
          selectedPath={selectedPath}
          onSelectFile={onSelectFile}
        />
      </div>
    </div>
  );
}
