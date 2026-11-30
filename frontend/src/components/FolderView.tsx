import { Folder, FileText, MessageSquare, Plus, Trash2 } from "lucide-react";
import { type ItemKind, type WorkspaceItemSummary } from "../api";

interface FolderViewProps {
  folder: WorkspaceItemSummary;
  childrenItems: WorkspaceItemSummary[];
  onOpenItem: (item: WorkspaceItemSummary) => void;
  onCreateItem: (kind: ItemKind, parentId: string) => void;
  onDeleteItem: (itemId: string) => void;
}

export default function FolderView({
  folder,
  childrenItems,
  onOpenItem,
  onCreateItem,
  onDeleteItem,
}: FolderViewProps) {
  return (
    <div className="folder-view">
      <div className="folder-view-header">
        <div className="folder-view-title">
          <Folder size={24} className="icon-folder" />
          <h1>{folder.title}</h1>
        </div>
        <div className="folder-view-actions">
          <button
            type="button"
            className="primary-sm-btn"
            onClick={() => onCreateItem("note", folder.id)}
          >
            <Plus size={14} /> Nowa notatka
          </button>
          <button
            type="button"
            className="ghost-btn"
            onClick={() => onCreateItem("chat", folder.id)}
          >
            <MessageSquare size={14} /> Nowy czat AI
          </button>
          <button
            type="button"
            className="ghost-btn"
            onClick={() => onCreateItem("folder", folder.id)}
          >
            <Folder size={14} /> Nowy podfolder
          </button>
        </div>
      </div>

      {childrenItems.length === 0 ? (
        <div className="empty-folder-box">
          <p className="muted">
            Ten folder jest pusty. Utwórz w środku notatkę, czat z AI albo podfolder.
          </p>
        </div>
      ) : (
        <div className="folder-grid">
          {childrenItems.map((child) => (
            <div key={child.id} className="folder-card">
              <button
                type="button"
                className="folder-card-main"
                onClick={() => onOpenItem(child)}
              >
                {child.kind === "folder" && (
                  <Folder size={20} className="icon-folder" />
                )}
                {child.kind === "note" && (
                  <FileText size={20} className="icon-note" />
                )}
                {child.kind === "chat" && (
                  <MessageSquare size={20} className="icon-chat" />
                )}
                <div className="folder-card-info">
                  <span className="folder-card-title">{child.title}</span>
                  <span className="folder-card-kind">
                    {child.kind === "folder"
                      ? "Folder"
                      : child.kind === "chat"
                        ? "Czat z AI"
                        : "Notatka"}
                  </span>
                </div>
              </button>
              <button
                type="button"
                className="icon-btn danger"
                title="Usuń"
                onClick={() => onDeleteItem(child.id)}
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
