import { useEffect, useState } from "react";
import { FileTree } from "./FileTree";
import { CodeViewer } from "./CodeViewer";
import type { Session } from "../types";

interface Props {
  session: Session;
}

export function Explorer({ session }: Props) {
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    setSelected(null);
  }, [session.id]);

  return (
    <div className="explorer">
      <div className="explorer-header">Files</div>
      <div className="explorer-tree">
        <FileTree
          sessionId={session.id}
          rootPath={session.cwd}
          selectedPath={selected}
          onSelectFile={setSelected}
        />
      </div>
      <div className="explorer-divider" />
      <div className="explorer-viewer">
        <CodeViewer sessionId={session.id} path={selected} />
      </div>
    </div>
  );
}
