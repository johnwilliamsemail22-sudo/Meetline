import {useCallback, useEffect, useState} from 'react';
import {CopilotSettingsModal} from './components/CopilotSettingsModal';
import {GuestCallView} from './components/GuestCallView';
import {HostCallView} from './components/HostCallView';
import {HostLobby} from './components/HostLobby';
import {OfflineBanner} from './components/OfflineBanner';
import {StandaloneAIChat} from './components/StandaloneAIChat';
import {useCopilotSettings} from './hooks/useCopilotSettings';
import {formatMeetingCode, generateMeetingCode, normalizeMeetingCode} from './lib/roomCode';
import type {ChatMessage} from './types';

const BRIEFING_STORAGE_KEY = 'clearline_briefing_messages_v1';

function loadBriefingMessages(): ChatMessage[] {
  try {
    const raw = localStorage.getItem(BRIEFING_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .slice(-40)
      .filter(
        (m): m is ChatMessage =>
          Boolean(m) &&
          typeof m.id === 'string' &&
          (m.role === 'user' || m.role === 'assistant') &&
          typeof m.text === 'string' &&
          typeof m.timestamp === 'number',
      );
  } catch {
    return [];
  }
}

type RouteState =
  | {view: 'lobby'}
  | {view: 'chat'}
  | {view: 'host_call'; roomCode: string}
  | {view: 'guest_call'; roomCode: string};

function parseCurrentRoute(): RouteState {
  const path = window.location.pathname;
  const search = new URLSearchParams(window.location.search);

  const roomQuery = search.get('room');
  if (roomQuery) {
    const code = normalizeMeetingCode(roomQuery);
    if (code) return {view: 'guest_call', roomCode: code};
  }

  const guestMatch = path.match(/^\/j\/([^/]+)\/?$/i);
  if (guestMatch) {
    const code = normalizeMeetingCode(guestMatch[1]);
    if (code) return {view: 'guest_call', roomCode: code};
  }

  const shortGuestMatch = path.match(/^\/([a-z0-9]{3}-[a-z0-9]{3})\/?$/i);
  if (shortGuestMatch) {
    const code = normalizeMeetingCode(shortGuestMatch[1]);
    if (code) return {view: 'guest_call', roomCode: code};
  }

  const hostMatch = path.match(/^\/call\/([^/]+)\/?$/i);
  if (hostMatch) {
    const code = normalizeMeetingCode(hostMatch[1]);
    if (code) return {view: 'host_call', roomCode: code};
  }

  if (/^\/chat\/?$/i.test(path)) {
    return {view: 'chat'};
  }

  return {view: 'lobby'};
}

export default function App() {
  const [route, setRoute] = useState<RouteState>(parseCurrentRoute);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>(loadBriefingMessages);
  const {settings, updateSettings} = useCopilotSettings();

  useEffect(() => {
    try {
      localStorage.setItem(BRIEFING_STORAGE_KEY, JSON.stringify(chatMessages.slice(-40)));
    } catch {
      // Ignore storage quota errors
    }
  }, [chatMessages]);

  const navigate = useCallback((nextPath: string, nextRoute: RouteState) => {
    if (window.location.pathname + window.location.search !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setRoute(nextRoute);
  }, []);

  useEffect(() => {
    const onPopState = () => setRoute(parseCurrentRoute());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (route.view === 'guest_call') {
      document.title = 'Meetline — Video Call';
    } else if (route.view === 'host_call') {
      document.title = `Meetline — ${formatMeetingCode(route.roomCode)}`;
    } else if (route.view === 'chat') {
      document.title = 'Meetline — Pre-Call Briefing';
    } else {
      document.title = 'Meetline — Video Call';
    }
  }, [route]);

  // Guest invite-link experience: completely isolated with zero AI components
  if (route.view === 'guest_call') {
    return (
      <>
        <OfflineBanner />
        <GuestCallView roomCode={route.roomCode} />
      </>
    );
  }

  return (
    <div className="h-dvh w-full overflow-auto bg-[#0B0D11]">
      <OfflineBanner />

      {route.view === 'lobby' && (
        <HostLobby
          settings={settings}
          briefingCount={chatMessages.length}
          onStartMeeting={() => {
            const code = generateMeetingCode();
            navigate(`/call/${formatMeetingCode(code)}`, {view: 'host_call', roomCode: code});
          }}
          onJoinMeeting={(code) => {
            navigate(`/call/${formatMeetingCode(code)}`, {view: 'host_call', roomCode: code});
          }}
          onOpenChat={() => navigate('/chat', {view: 'chat'})}
          onOpenSettings={() => setSettingsOpen(true)}
        />
      )}

      {route.view === 'chat' && (
        <StandaloneAIChat
          messages={chatMessages}
          onMessagesChange={setChatMessages}
          settings={settings}
          backLabel="Lobby"
          onBack={() => navigate('/', {view: 'lobby'})}
          onOpenSettings={() => setSettingsOpen(true)}
          onStartMeeting={() => {
            const code = generateMeetingCode();
            navigate(`/call/${formatMeetingCode(code)}`, {view: 'host_call', roomCode: code});
          }}
        />
      )}

      {route.view === 'host_call' && (
        <HostCallView
          roomCode={route.roomCode}
          settings={settings}
          chatMessages={chatMessages}
          onChatMessagesChange={setChatMessages}
          onOpenSettings={() => setSettingsOpen(true)}
          onLeaveCall={() => navigate('/', {view: 'lobby'})}
        />
      )}

      <CopilotSettingsModal
        open={settingsOpen}
        settings={settings}
        onSave={updateSettings}
        onClose={() => setSettingsOpen(false)}
      />
    </div>
  );
}
