import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Command, ID, PenKind, Stroke } from '../model/types';
import type { Item } from '../items/types';
import type { PaperSpec } from '../canvas/paper';

export const DB_NAME = 'inkpad';
export const DB_VERSION = 1;

export type { PaperSpec };
export interface Notebook {
  id: ID;
  folderId: ID | null;
  title: string;
  cover: { color: string };
  mode: 'infinite' | 'paged';
  paper: PaperSpec;
  tags: string[];
  favorite: boolean;
  pinned: boolean;
  pageOrder: ID[];
  createdAt: number;
  updatedAt: number;
  deletedAt?: number;
}
export interface Page {
  id: ID;
  notebookId: ID;
  paper: PaperSpec;
  size?: { w: number; h: number };
  bookmarked: boolean;
  updatedAt: number;
}
export interface UndoRecord {
  pageId: ID;
  entries: Command[];
  cursor: number;
}
export interface Setting {
  key: string;
  value: unknown;
}

interface Keyed {
  id: ID;
  [k: string]: unknown;
}
interface PageScoped extends Keyed {
  pageId: ID;
}

export interface InkpadSchema extends DBSchema {
  folders: { key: ID; value: Keyed };
  notebooks: { key: ID; value: Notebook };
  pages: { key: ID; value: Page };
  strokes: { key: ID; value: Stroke; indexes: { pageId: ID } };
  items: { key: ID; value: Item; indexes: { pageId: ID } };
  assets: { key: ID; value: Keyed };
  snapshots: { key: ID; value: PageScoped; indexes: { pageId: ID } };
  undo: { key: ID; value: UndoRecord };
  settings: { key: string; value: Setting };
  search: { key: string; value: { token: string; ids: ID[] } };
}

export type InkpadDB = IDBPDatabase<InkpadSchema>;
export type { PenKind };

export function openInkpadDB(name: string = DB_NAME): Promise<InkpadDB> {
  return openDB<InkpadSchema>(name, DB_VERSION, {
    upgrade(db, oldVersion) {
      if (oldVersion < 1) {
        db.createObjectStore('folders', { keyPath: 'id' });
        db.createObjectStore('notebooks', { keyPath: 'id' });
        db.createObjectStore('pages', { keyPath: 'id' });
        db.createObjectStore('strokes', { keyPath: 'id' }).createIndex('pageId', 'pageId');
        db.createObjectStore('items', { keyPath: 'id' }).createIndex('pageId', 'pageId');
        db.createObjectStore('assets', { keyPath: 'id' });
        db.createObjectStore('snapshots', { keyPath: 'id' }).createIndex('pageId', 'pageId');
        db.createObjectStore('undo', { keyPath: 'pageId' });
        db.createObjectStore('settings', { keyPath: 'key' });
        db.createObjectStore('search', { keyPath: 'token' });
      }
    },
  });
}
