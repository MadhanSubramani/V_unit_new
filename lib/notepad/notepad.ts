import { db } from "../firebase";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  Timestamp,
  updateDoc,
  type Unsubscribe,
} from "firebase/firestore";
import { Notepad, NotepadFormData } from "@/types/notepad";
import { stripUndefined } from "@/lib/kyc/stripUndefined";
import { col } from "@/lib/firebaseEnv";

const REF = () => collection(db, col("notepad"));

export async function getNotepads(): Promise<Notepad[]> {
  const snap = await getDocs(query(REF(), orderBy("updatedAt", "desc")));
  return snap.docs.map((d) => ({
    id: d.id,
    ...(d.data() as Omit<Notepad, "id">),
  }));
}

function updatedMillis(note: Notepad) {
  const value = (note as { updatedAt?: unknown }).updatedAt;
  return value instanceof Timestamp ? value.toMillis() : 0;
}

/**
 * Live list of notes, newest first. Fires immediately with the current list
 * and again whenever any user creates, edits or deletes a note.
 */
export function subscribeNotepads(
  onData: (notes: Notepad[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  return onSnapshot(
    REF(),
    (snap) => {
      const notes = snap.docs.map((d) => ({
        id: d.id,
        // A just-saved note has a pending server time; use the local estimate
        // so it sorts to the top instead of jumping around.
        ...(d.data({ serverTimestamps: "estimate" }) as Omit<Notepad, "id">),
      }));
      onData(notes.sort((a, b) => updatedMillis(b) - updatedMillis(a)));
    },
    (error) => onError?.(error)
  );
}

export async function createNotepad(data: NotepadFormData, createdBy: string) {
  return addDoc(
    REF(),
    stripUndefined({
      header: data.header,
      content: data.content,
      createdBy,
      updatedBy: createdBy,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );
}

export async function updateNotepad(
  id: string,
  data: Partial<NotepadFormData>,
  updatedBy: string
) {
  await updateDoc(
    doc(db, col("notepad"), id),
    stripUndefined({
      ...data,
      updatedBy,
      updatedAt: serverTimestamp(),
    })
  );
}

export async function deleteNotepad(id: string) {
  await deleteDoc(doc(db, col("notepad"), id));
}
