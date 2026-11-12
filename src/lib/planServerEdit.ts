import "server-only";

import { getSchema } from "@tiptap/core";
import { Node as ProseMirrorNode, type Schema } from "@tiptap/pm/model";
import { EditorState, type Transaction } from "@tiptap/pm/state";
import { DocumentRevisionSource } from "@prisma/client";

import { lockDocumentRow } from "@/lib/documentAuth";
import { recordDocumentRevision } from "@/lib/documentRevisions";
import { getEditorExtensions } from "@/lib/editorExtensions";
import { prisma } from "@/lib/prisma";

let schema: Schema | null = null;

/** The editor's schema, for building plan edits on the server. */
export function planSchema() {
  schema ??= getSchema(getEditorExtensions({ taskItemControls: false }));
  return schema;
}

/**
 * Applies an edit to a plan on the server, the way the editor would: under a
 * row lock, as a new revision. An editor that has the plan open sees the newer
 * revision and asks the person to reload. Returns the saved content, or null
 * when the edit changed nothing or the stored plan could not be read.
 */
export async function editPlanOnServer({
  documentId,
  actorId,
  edit,
}: {
  documentId: string;
  actorId: string;
  edit: (state: EditorState) => Transaction | null;
}): Promise<object | null> {
  return prisma.$transaction(async (transaction) => {
    if (!(await lockDocumentRow(transaction, documentId))) return null;
    const current = await transaction.document.findUnique({
      where: { id: documentId },
      select: { content: true },
    });
    if (!current?.content) return null;
    let state: EditorState;
    try {
      state = EditorState.create({ doc: ProseMirrorNode.fromJSON(planSchema(), current.content) });
    } catch {
      return null;
    }
    const tr = edit(state);
    if (!tr?.docChanged) return null;
    const content = tr.doc.toJSON() as object;
    const document = await transaction.document.update({
      where: { id: documentId },
      data: { content, revision: { increment: 1 } },
    });
    await recordDocumentRevision(transaction, document, {
      source: DocumentRevisionSource.USER,
      actorId,
    });
    return content;
  });
}
