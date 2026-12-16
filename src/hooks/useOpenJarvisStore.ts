import { useState, useEffect, useCallback, useRef } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  limit,
  onSnapshot,
  serverTimestamp,
  increment,
  type Timestamp,
} from 'firebase/firestore';
import {
  auth,
  db,
  OperationType,
  handleFirestoreError,
  testFirestoreConnection,
} from '../lib/firebase';
import type {
  ChatMessage,
  ChatSession,
  ClientAction,
  MemoryCategory,
  MemoryItem,
  NoteItem,
  TaskItem,
  TaskPriority,
  TaskStatus,
  ThinkingLevel,
  UserPreferences,
  VoiceName,
} from '../types';

const GUEST_STORAGE_KEY = 'openjarvis_guest_workspace_v1';

interface GuestWorkspace {
  sessions: ChatSession[];
  messagesBySession: Record<string, ChatMessage[]>;
  memories: MemoryItem[];
  tasks: TaskItem[];
  notes: NoteItem[];
  preferences: UserPreferences;
}

const DEFAULT_PREFS: UserPreferences = {
  preferredVoice: 'Zephyr',
  thinkingLevel: 'medium',
};

function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 9);
  return `${prefix}_${Date.now()}_${rand}`;
}

function toMillis(ts: unknown): number {
  if (typeof ts === 'number') return ts;
  if (ts && typeof (ts as Timestamp).toMillis === 'function') {
    return (ts as Timestamp).toMillis();
  }
  return Date.now();
}

function loadGuestWorkspace(): GuestWorkspace {
  try {
    const raw = localStorage.getItem(GUEST_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<GuestWorkspace>;
      return {
        sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
        messagesBySession: parsed.messagesBySession ?? {},
        memories: Array.isArray(parsed.memories) ? parsed.memories : [],
        tasks: Array.isArray(parsed.tasks) ? parsed.tasks : [],
        notes: Array.isArray(parsed.notes) ? parsed.notes : [],
        preferences: parsed.preferences ?? DEFAULT_PREFS,
      };
    }
  } catch {
    // ignore corrupt localStorage
  }
  return {
    sessions: [],
    messagesBySession: {},
    memories: [],
    tasks: [],
    notes: [],
    preferences: DEFAULT_PREFS,
  };
}

export function useOpenJarvisStore() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [firestoreOnline, setFirestoreOnline] = useState(true);
  const [asyncError, setAsyncError] = useState<Error | null>(null);

  const [guestState, setGuestState] = useState<GuestWorkspace>(() => loadGuestWorkspace());
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [preferences, setPreferences] = useState<UserPreferences>(DEFAULT_PREFS);

  if (asyncError) {
    throw asyncError;
  }

  const isCloudMode = Boolean(authReady && user && user.emailVerified);

  useEffect(() => {
    testFirestoreConnection().then(setFirestoreOnline);
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  // Persist guest workspace in localStorage
  useEffect(() => {
    if (!isCloudMode) {
      try {
        localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(guestState));
      } catch {
        // ignore storage quota errors
      }
    }
  }, [guestState, isCloudMode]);

  // Sync guest state into active view state when signed out
  useEffect(() => {
    if (!authReady || isCloudMode) return;
    setSessions(guestState.sessions);
    setMemories(guestState.memories);
    setTasks(guestState.tasks);
    setNotes(guestState.notes);
    setPreferences(guestState.preferences);
    if (activeSessionId) {
      setMessages(guestState.messagesBySession[activeSessionId] ?? []);
    } else {
      setMessages([]);
    }
  }, [authReady, isCloudMode, guestState, activeSessionId]);

  // Ensure user profile exists and subscribe to preferences in Cloud mode
  useEffect(() => {
    if (!isCloudMode || !user) return;
    const uid = user.uid;
    const profilePath = `users/${uid}/private/profile`;
    const profileRef = doc(db, 'users', uid, 'private', 'profile');

    const unsubProfile = onSnapshot(
      profileRef,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          setPreferences({
            preferredVoice: (data.preferredVoice as VoiceName) || 'Charon',
            thinkingLevel: (data.thinkingLevel as ThinkingLevel) || 'medium',
          });
        } else {
          setDoc(profileRef, {
            ownerId: uid,
            displayName: (user.displayName || user.email || 'JARVIS User').slice(0, 120),
            email: (user.email || '').slice(0, 200),
            preferredVoice: 'Charon',
            thinkingLevel: 'medium',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }).catch((err) => {
            try {
              handleFirestoreError(err, OperationType.WRITE, profilePath);
            } catch (thrown) {
              setAsyncError(thrown as Error);
            }
          });
        }
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.GET, profilePath);
        } catch (thrown) {
          setAsyncError(thrown as Error);
        }
      }
    );

    const sessionsPath = `users/${uid}/sessions`;
    const unsubSessions = onSnapshot(
      query(collection(db, sessionsPath), where('ownerId', '==', uid), limit(40)),
      (snap) => {
        const list: ChatSession[] = snap.docs
          .map((d) => {
            const data = d.data({ serverTimestamps: 'estimate' });
            return {
              id: d.id,
              title: String(data.title || 'New Session'),
              lastMessagePreview: String(data.lastMessagePreview || ''),
              interactionCount: Number(data.interactionCount || 0),
              createdAtMs: toMillis(data.createdAt),
              updatedAtMs: toMillis(data.updatedAt),
            };
          })
          .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
        setSessions(list);
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, sessionsPath);
        } catch (thrown) {
          setAsyncError(thrown as Error);
        }
      }
    );

    const memoriesPath = `users/${uid}/memories`;
    const unsubMemories = onSnapshot(
      query(collection(db, memoriesPath), where('ownerId', '==', uid), limit(50)),
      (snap) => {
        const list: MemoryItem[] = snap.docs
          .map((d) => {
            const data = d.data({ serverTimestamps: 'estimate' });
            return {
              id: d.id,
              fact: String(data.fact || ''),
              category: (data.category as MemoryCategory) || 'fact',
              source: (data.source as 'assistant' | 'user') || 'user',
              pinned: Boolean(data.pinned),
              createdAtMs: toMillis(data.createdAt),
              updatedAtMs: toMillis(data.updatedAt),
            };
          })
          .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
        setMemories(list);
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, memoriesPath);
        } catch (thrown) {
          setAsyncError(thrown as Error);
        }
      }
    );

    const tasksPath = `users/${uid}/tasks`;
    const unsubTasks = onSnapshot(
      query(collection(db, tasksPath), where('ownerId', '==', uid), limit(50)),
      (snap) => {
        const list: TaskItem[] = snap.docs
          .map((d) => {
            const data = d.data({ serverTimestamps: 'estimate' });
            return {
              id: d.id,
              title: String(data.title || ''),
              notes: String(data.notes || ''),
              priority: (data.priority as TaskPriority) || 'medium',
              status: (data.status as TaskStatus) || 'pending',
              dueDate: String(data.dueDate || ''),
              createdAtMs: toMillis(data.createdAt),
              updatedAtMs: toMillis(data.updatedAt),
            };
          })
          .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
        setTasks(list);
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, tasksPath);
        } catch (thrown) {
          setAsyncError(thrown as Error);
        }
      }
    );

    const notesPath = `users/${uid}/notes`;
    const unsubNotes = onSnapshot(
      query(collection(db, notesPath), where('ownerId', '==', uid), limit(50)),
      (snap) => {
        const list: NoteItem[] = snap.docs
          .map((d) => {
            const data = d.data({ serverTimestamps: 'estimate' });
            return {
              id: d.id,
              title: String(data.title || ''),
              content: String(data.content || ''),
              topic: String(data.topic || 'general'),
              createdAtMs: toMillis(data.createdAt),
              updatedAtMs: toMillis(data.updatedAt),
            };
          })
          .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
        setNotes(list);
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, notesPath);
        } catch (thrown) {
          setAsyncError(thrown as Error);
        }
      }
    );

    return () => {
      unsubProfile();
      unsubSessions();
      unsubMemories();
      unsubTasks();
      unsubNotes();
    };
  }, [isCloudMode, user]);

  // Subscribe to active session messages in Cloud mode
  useEffect(() => {
    if (!isCloudMode || !user || !activeSessionId) {
      if (isCloudMode) setMessages([]);
      return;
    }
    const uid = user.uid;
    const messagesPath = `users/${uid}/sessions/${activeSessionId}/messages`;
    const unsub = onSnapshot(
      query(collection(db, messagesPath), where('ownerId', '==', uid), limit(100)),
      (snap) => {
        const list: ChatMessage[] = snap.docs
          .map((d) => {
            const data = d.data({ serverTimestamps: 'estimate' });
            return {
              id: d.id,
              sessionId: String(data.sessionId || activeSessionId),
              role: (data.role as 'user' | 'assistant') || 'user',
              content: String(data.content || ''),
              model: String(data.model || 'gemini-4-hydrogen'),
              thinkingLevel: (data.thinkingLevel as ThinkingLevel) || 'medium',
              latencyMs: Number(data.latencyMs || 0),
              citations: Array.isArray(data.citations) ? data.citations : undefined,
              createdAtMs: toMillis(data.createdAt),
            };
          })
          .sort((a, b) => a.createdAtMs - b.createdAtMs);
        setMessages(list);
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, messagesPath);
        } catch (thrown) {
          setAsyncError(thrown as Error);
        }
      }
    );
    return unsub;
  }, [isCloudMode, user, activeSessionId]);

  const tasksRef = useRef(tasks);
  tasksRef.current = tasks;

  const updatePreferences = useCallback(
    async (partial: Partial<UserPreferences>) => {
      const next = { ...preferences, ...partial };
      setPreferences(next);
      if (isCloudMode && user) {
        const path = `users/${user.uid}/private/profile`;
        try {
          await updateDoc(doc(db, 'users', user.uid, 'private', 'profile'), {
            preferredVoice: next.preferredVoice,
            thinkingLevel: next.thinkingLevel,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
      } else {
        setGuestState((prev) => ({ ...prev, preferences: next }));
      }
    },
    [isCloudMode, preferences, user]
  );

  const ensureSession = useCallback(
    async (initialTitle: string): Promise<string> => {
      if (activeSessionId) return activeSessionId;
      const newId = makeId('sess');
      const cleanTitle = initialTitle.trim().slice(0, 160) || 'New Conversation';
      const now = Date.now();
      if (isCloudMode && user) {
        const path = `users/${user.uid}/sessions/${newId}`;
        try {
          await setDoc(doc(db, 'users', user.uid, 'sessions', newId), {
            ownerId: user.uid,
            title: cleanTitle,
            lastMessagePreview: '',
            interactionCount: 0,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, path);
        }
      } else {
        const created: ChatSession = {
          id: newId,
          title: cleanTitle,
          lastMessagePreview: '',
          interactionCount: 0,
          createdAtMs: now,
          updatedAtMs: now,
        };
        setGuestState((prev) => ({
          ...prev,
          sessions: [created, ...prev.sessions],
          messagesBySession: { ...prev.messagesBySession, [newId]: [] },
        }));
      }
      setActiveSessionId(newId);
      return newId;
    },
    [activeSessionId, isCloudMode, user]
  );

  const appendMessage = useCallback(
    async (
      sessionId: string,
      msg: Omit<ChatMessage, 'id' | 'sessionId' | 'createdAtMs'>
    ): Promise<void> => {
      const msgId = makeId('msg');
      const now = Date.now();
      const safeContent = msg.content.slice(0, 25000);
      const preview = safeContent.replace(/\s+/g, ' ').trim().slice(0, 290);

      if (isCloudMode && user) {
        const msgPath = `users/${user.uid}/sessions/${sessionId}/messages/${msgId}`;
        const sessPath = `users/${user.uid}/sessions/${sessionId}`;
        try {
          const docPayload: Record<string, unknown> = {
            ownerId: user.uid,
            sessionId,
            role: msg.role,
            content: safeContent,
            model: msg.model.slice(0, 80),
            thinkingLevel: msg.thinkingLevel,
            latencyMs: Math.min(Math.max(0, msg.latencyMs), 600000),
            createdAt: serverTimestamp(),
          };
          if (msg.citations && msg.citations.length > 0) {
            docPayload.citations = msg.citations.slice(0, 20);
          }
          await setDoc(
            doc(db, 'users', user.uid, 'sessions', sessionId, 'messages', msgId),
            docPayload
          );
          await updateDoc(doc(db, 'users', user.uid, 'sessions', sessionId), {
            lastMessagePreview: preview,
            interactionCount: increment(1),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `${msgPath} / ${sessPath}`);
        }
      } else {
        const fullMsg: ChatMessage = {
          ...msg,
          id: msgId,
          sessionId,
          content: safeContent,
          createdAtMs: now,
        };
        setGuestState((prev) => {
          const existingMsgs = prev.messagesBySession[sessionId] ?? [];
          const updatedSessions = prev.sessions.map((s) =>
            s.id === sessionId
              ? {
                  ...s,
                  lastMessagePreview: preview,
                  interactionCount: s.interactionCount + 1,
                  updatedAtMs: now,
                }
              : s
          );
          return {
            ...prev,
            sessions: updatedSessions,
            messagesBySession: {
              ...prev.messagesBySession,
              [sessionId]: [...existingMsgs, fullMsg],
            },
          };
        });
      }
    },
    [isCloudMode, user]
  );

  const deleteSession = useCallback(
    async (sessionId: string) => {
      if (activeSessionId === sessionId) {
        setActiveSessionId(null);
      }
      if (isCloudMode && user) {
        const path = `users/${user.uid}/sessions/${sessionId}`;
        try {
          await deleteDoc(doc(db, 'users', user.uid, 'sessions', sessionId));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, path);
        }
      } else {
        setGuestState((prev) => {
          const restMsgs = { ...prev.messagesBySession };
          delete restMsgs[sessionId];
          return {
            ...prev,
            sessions: prev.sessions.filter((s) => s.id !== sessionId),
            messagesBySession: restMsgs,
          };
        });
      }
    },
    [activeSessionId, isCloudMode, user]
  );

  const addMemory = useCallback(
    async (input: {
      fact: string;
      category: MemoryCategory;
      source?: 'assistant' | 'user';
      pinned?: boolean;
    }) => {
      const fact = input.fact.trim().slice(0, 1000);
      if (!fact) return;
      const memId = makeId('mem');
      const now = Date.now();
      const source = input.source ?? 'user';
      const pinned = Boolean(input.pinned);

      if (isCloudMode && user) {
        const path = `users/${user.uid}/memories/${memId}`;
        try {
          await setDoc(doc(db, 'users', user.uid, 'memories', memId), {
            ownerId: user.uid,
            fact,
            category: input.category,
            source,
            pinned,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, path);
        }
      } else {
        const item: MemoryItem = {
          id: memId,
          fact,
          category: input.category,
          source,
          pinned,
          createdAtMs: now,
          updatedAtMs: now,
        };
        setGuestState((prev) => ({ ...prev, memories: [item, ...prev.memories] }));
      }
    },
    [isCloudMode, user]
  );

  const updateMemory = useCallback(
    async (id: string, patch: Partial<Pick<MemoryItem, 'fact' | 'category' | 'pinned'>>) => {
      const now = Date.now();
      const target = memories.find((m) => m.id === id);
      if (!target) return;
      const nextFact = (patch.fact ?? target.fact).trim().slice(0, 1000);
      const nextCat = patch.category ?? target.category;
      const nextPinned = patch.pinned ?? target.pinned;

      if (isCloudMode && user) {
        const path = `users/${user.uid}/memories/${id}`;
        try {
          await updateDoc(doc(db, 'users', user.uid, 'memories', id), {
            fact: nextFact,
            category: nextCat,
            pinned: nextPinned,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
      } else {
        setGuestState((prev) => ({
          ...prev,
          memories: prev.memories.map((m) =>
            m.id === id
              ? { ...m, fact: nextFact, category: nextCat, pinned: nextPinned, updatedAtMs: now }
              : m
          ),
        }));
      }
    },
    [isCloudMode, memories, user]
  );

  const deleteMemory = useCallback(
    async (id: string) => {
      if (isCloudMode && user) {
        const path = `users/${user.uid}/memories/${id}`;
        try {
          await deleteDoc(doc(db, 'users', user.uid, 'memories', id));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, path);
        }
      } else {
        setGuestState((prev) => ({
          ...prev,
          memories: prev.memories.filter((m) => m.id !== id),
        }));
      }
    },
    [isCloudMode, user]
  );

  const addTask = useCallback(
    async (input: {
      title: string;
      priority?: TaskPriority;
      dueDate?: string;
      notes?: string;
    }) => {
      const title = input.title.trim().slice(0, 200);
      if (!title) return;
      const taskId = makeId('tsk');
      const now = Date.now();
      const priority = input.priority ?? 'medium';
      const dueDate = (input.dueDate ?? '').trim().slice(0, 40);
      const notes = (input.notes ?? '').trim().slice(0, 2000);

      if (isCloudMode && user) {
        const path = `users/${user.uid}/tasks/${taskId}`;
        try {
          await setDoc(doc(db, 'users', user.uid, 'tasks', taskId), {
            ownerId: user.uid,
            title,
            notes,
            priority,
            status: 'pending',
            dueDate,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, path);
        }
      } else {
        const item: TaskItem = {
          id: taskId,
          title,
          notes,
          priority,
          status: 'pending',
          dueDate,
          createdAtMs: now,
          updatedAtMs: now,
        };
        setGuestState((prev) => ({ ...prev, tasks: [item, ...prev.tasks] }));
      }
    },
    [isCloudMode, user]
  );

  const toggleTaskStatus = useCallback(
    async (id: string, nextStatus?: TaskStatus) => {
      const current = tasksRef.current.find((t) => t.id === id);
      if (!current) return;
      const status: TaskStatus =
        nextStatus ?? (current.status === 'pending' ? 'completed' : 'pending');
      const now = Date.now();

      if (isCloudMode && user) {
        const path = `users/${user.uid}/tasks/${id}`;
        try {
          await updateDoc(doc(db, 'users', user.uid, 'tasks', id), {
            status,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
      } else {
        setGuestState((prev) => ({
          ...prev,
          tasks: prev.tasks.map((t) =>
            t.id === id ? { ...t, status, updatedAtMs: now } : t
          ),
        }));
      }
    },
    [isCloudMode, user]
  );

  const deleteTask = useCallback(
    async (id: string) => {
      if (isCloudMode && user) {
        const path = `users/${user.uid}/tasks/${id}`;
        try {
          await deleteDoc(doc(db, 'users', user.uid, 'tasks', id));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, path);
        }
      } else {
        setGuestState((prev) => ({
          ...prev,
          tasks: prev.tasks.filter((t) => t.id !== id),
        }));
      }
    },
    [isCloudMode, user]
  );

  const addNote = useCallback(
    async (input: { title: string; content: string; topic?: string }) => {
      const title = input.title.trim().slice(0, 200);
      if (!title) return;
      const content = input.content.trim().slice(0, 15000);
      const topic = (input.topic ?? 'general').trim().slice(0, 60);
      const noteId = makeId('note');
      const now = Date.now();

      if (isCloudMode && user) {
        const path = `users/${user.uid}/notes/${noteId}`;
        try {
          await setDoc(doc(db, 'users', user.uid, 'notes', noteId), {
            ownerId: user.uid,
            title,
            content,
            topic,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, path);
        }
      } else {
        const item: NoteItem = {
          id: noteId,
          title,
          content,
          topic,
          createdAtMs: now,
          updatedAtMs: now,
        };
        setGuestState((prev) => ({ ...prev, notes: [item, ...prev.notes] }));
      }
    },
    [isCloudMode, user]
  );

  const updateNote = useCallback(
    async (id: string, patch: { title: string; content: string; topic: string }) => {
      const title = patch.title.trim().slice(0, 200);
      const content = patch.content.trim().slice(0, 15000);
      const topic = patch.topic.trim().slice(0, 60);
      const now = Date.now();
      if (!title) return;

      if (isCloudMode && user) {
        const path = `users/${user.uid}/notes/${id}`;
        try {
          await updateDoc(doc(db, 'users', user.uid, 'notes', id), {
            title,
            content,
            topic,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
      } else {
        setGuestState((prev) => ({
          ...prev,
          notes: prev.notes.map((n) =>
            n.id === id ? { ...n, title, content, topic, updatedAtMs: now } : n
          ),
        }));
      }
    },
    [isCloudMode, user]
  );

  const deleteNote = useCallback(
    async (id: string) => {
      if (isCloudMode && user) {
        const path = `users/${user.uid}/notes/${id}`;
        try {
          await deleteDoc(doc(db, 'users', user.uid, 'notes', id));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, path);
        }
      } else {
        setGuestState((prev) => ({
          ...prev,
          notes: prev.notes.filter((n) => n.id !== id),
        }));
      }
    },
    [isCloudMode, user]
  );

  const applyClientAction = useCallback(
    async (action: ClientAction) => {
      const p = action.payload;
      if (action.type === 'save_memory') {
        await addMemory({
          fact: String(p.fact ?? ''),
          category: (['preference', 'fact', 'workflow', 'context'].includes(String(p.category))
            ? String(p.category)
            : 'fact') as MemoryCategory,
          source: 'assistant',
          pinned: Boolean(p.pinned),
        });
      } else if (action.type === 'create_task') {
        await addTask({
          title: String(p.title ?? ''),
          priority: (['low', 'medium', 'high'].includes(String(p.priority))
            ? String(p.priority)
            : 'medium') as TaskPriority,
          dueDate: String(p.dueDate ?? ''),
          notes: String(p.notes ?? ''),
        });
      } else if (action.type === 'complete_task') {
        const targetId = String(p.taskId ?? '');
        const titleQuery = String(p.titleQuery ?? '').toLowerCase();
        const found =
          tasksRef.current.find((t) => t.id === targetId) ||
          tasksRef.current.find(
            (t) => t.status === 'pending' && titleQuery && t.title.toLowerCase().includes(titleQuery)
          );
        if (found) {
          await toggleTaskStatus(found.id, 'completed');
        }
      } else if (action.type === 'save_note') {
        await addNote({
          title: String(p.title ?? ''),
          content: String(p.content ?? ''),
          topic: String(p.topic ?? 'general'),
        });
      }
    },
    [addMemory, addNote, addTask, toggleTaskStatus]
  );

  return {
    user,
    authReady,
    isCloudMode,
    firestoreOnline,
    sessions,
    activeSessionId,
    setActiveSessionId,
    messages,
    memories,
    tasks,
    notes,
    preferences,
    updatePreferences,
    ensureSession,
    appendMessage,
    deleteSession,
    addMemory,
    updateMemory,
    deleteMemory,
    addTask,
    toggleTaskStatus,
    deleteTask,
    addNote,
    updateNote,
    deleteNote,
    applyClientAction,
  };
}
