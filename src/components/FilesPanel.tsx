import { FileTree } from "./FileTree";
import { DragHandle } from "./PanelLayout";
import type { Session } from "../types";

interface Props {
  session: Session;
  selectedPath: string | null;
  onSelectFile: (path: string) => void;
}

export function FilesPanel({ session, selectedPath, onSelectFile }: Props) {
  return (
    <div className="files-panel">
      <div className="files-panel-header">
        <DragHandle panelId="files" />
        <span>Files</span>
      </div>
      <div className="files-panel-body">
        <FileTree
          sessionId={session.id}
          rootPath={session.cwd}
          selectedPath={selectedPath}
          onSelectFile={onSelectFile}
        />
      </div>
    </div>
  );
}
