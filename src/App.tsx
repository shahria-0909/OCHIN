import { useRef, useState } from 'react';
import { CameraMicPermissionModal } from './components/CameraMicPermissionModal';
import { LandingPage } from './components/LandingPage';
import { ModerationBanner } from './components/ModerationBanner';
import { PolicyPages } from './components/PolicyPages';
import { TextChatWorkspace } from './components/TextChatWorkspace';
import { TopNav } from './components/TopNav';
import { VideoChatWorkspace } from './components/VideoChatWorkspace';
import { useOchinSession } from './hooks/useOchinSession';
import { useWebRTC } from './hooks/useWebRTC';
import type { ActivePage, ChatMode, RegionMode } from './types/ochin';

export default function App() {
  const [activePage, setActivePage] = useState<ActivePage>('home');
  const [selectedRegion, setSelectedRegion] = useState<RegionMode>('bangladesh');
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [permissionModalOpen, setPermissionModalOpen] = useState(false);
  const [launchVideoAfterPermission, setLaunchVideoAfterPermission] = useState(false);
  const selectorRef = useRef<HTMLDivElement | null>(null);

  const rtcCallbacksRef = useRef<{
    handlePeerReady: () => void;
    handleOffer: (sdp: RTCSessionDescriptionInit, roomId?: string) => void;
    handleAnswer: (sdp: RTCSessionDescriptionInit, roomId?: string) => void;
    handleIceCandidate: (cand: RTCIceCandidateInit, roomId?: string) => void;
    destroyPeerConnection: () => void;
  }>({
    handlePeerReady: () => {},
    handleOffer: () => {},
    handleAnswer: () => {},
    handleIceCandidate: () => {},
    destroyPeerConnection: () => {},
  });

  const session = useOchinSession({
    onPeerReady: () => rtcCallbacksRef.current.handlePeerReady(),
    onOffer: (sdp, rid) => rtcCallbacksRef.current.handleOffer(sdp, rid),
    onAnswer: (sdp, rid) => rtcCallbacksRef.current.handleAnswer(sdp, rid),
    onIceCandidate: (cand, rid) => rtcCallbacksRef.current.handleIceCandidate(cand, rid),
    onRoomClosed: () => rtcCallbacksRef.current.destroyPeerConnection(),
  });

  const webrtc = useWebRTC({
    enabled: session.activeMode === 'video' && session.isOnline && session.matchPhase !== 'error',
    roomId: session.roomId,
    isInitiator: session.isInitiator,
    sendSignal: session.sendWs,
  });

  rtcCallbacksRef.current = {
    handlePeerReady: webrtc.handlePeerReady,
    handleOffer: webrtc.handleOffer,
    handleAnswer: webrtc.handleAnswer,
    handleIceCandidate: webrtc.handleIceCandidate,
    destroyPeerConnection: webrtc.destroyPeerConnection,
  };

  const handleStartChat = (mode: ChatMode) => {
    if (!session.isOnline || !session.wsConnected) return;
    session.startChat(mode, selectedRegion, ageConfirmed);
  };

  const handleRequestVideoEntry = () => {
    if (!session.isOnline || !session.wsConnected) return;
    if (webrtc.localStream) {
      handleStartChat('video');
    } else {
      setLaunchVideoAfterPermission(true);
      setPermissionModalOpen(true);
    }
  };

  const handleAllowMediaAndContinue = async () => {
    const stream = await webrtc.requestMedia();
    if (stream) {
      setPermissionModalOpen(false);
      if (launchVideoAfterPermission) {
        setLaunchVideoAfterPermission(false);
        handleStartChat('video');
      }
    }
  };

  const handleHeaderStartAction = () => {
    if (activePage !== 'home') {
      setActivePage('home');
      window.setTimeout(() => {
        selectorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 60);
    } else {
      selectorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  if (session.activeMode === 'video' && !session.restriction) {
    return (
      <VideoChatWorkspace
        region={session.activeRegion}
        matchPhase={session.matchPhase}
        statusMessage={session.statusMessage}
        worldwideSuggestion={session.worldwideSuggestion}
        onlineCount={session.onlineCount}
        messages={session.messages}
        partnerTyping={session.partnerTyping}
        chatWarning={session.chatWarning}
        localStream={webrtc.localStream}
        remoteStream={webrtc.remoteStream}
        remoteHasVideo={webrtc.remoteHasVideo}
        remoteTrackVersion={webrtc.remoteTrackVersion}
        hasTurnServer={webrtc.hasTurnServer}
        permissionState={webrtc.permissionState}
        permissionError={webrtc.permissionError}
        rtcState={webrtc.rtcState}
        connectionPhase={webrtc.connectionPhase}
        connectionSlow={webrtc.connectionSlow}
        micEnabled={webrtc.micEnabled}
        camEnabled={webrtc.camEnabled}
        micLevel={webrtc.micLevel}
        onRetryPermissions={webrtc.requestMedia}
        onRetryConnection={webrtc.retryConnection}
        onToggleMic={webrtc.toggleMic}
        onToggleCam={webrtc.toggleCam}
        onAcceptWorldwideSwitch={session.acceptWorldwideSwitch}
        onDeclineWorldwideSwitch={session.declineWorldwideSwitch}
        onSendMessage={session.sendMessage}
        onTyping={session.sendTyping}
        onConfirmNext={session.confirmNextStranger}
        onRetrySearch={() => session.startChat('video', session.activeRegion, ageConfirmed)}
        onBlock={session.blockStranger}
        onReport={session.reportStranger}
        onLeave={session.leaveConversation}
      />
    );
  }

  if (session.activeMode === 'text' && !session.restriction) {
    return (
      <TextChatWorkspace
        region={session.activeRegion}
        matchPhase={session.matchPhase}
        statusMessage={session.statusMessage}
        worldwideSuggestion={session.worldwideSuggestion}
        onlineCount={session.onlineCount}
        messages={session.messages}
        partnerTyping={session.partnerTyping}
        chatWarning={session.chatWarning}
        onAcceptWorldwideSwitch={session.acceptWorldwideSwitch}
        onDeclineWorldwideSwitch={session.declineWorldwideSwitch}
        onSendMessage={session.sendMessage}
        onTyping={session.sendTyping}
        onConfirmNext={session.confirmNextStranger}
        onRetrySearch={() => session.startChat('text', session.activeRegion, ageConfirmed)}
        onBlock={session.blockStranger}
        onReport={session.reportStranger}
        onLeave={session.leaveConversation}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#0D0E12] text-slate-100">
      <TopNav
        activePage={activePage}
        onNavigate={(page) => {
          setActivePage(page);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onStartAction={handleHeaderStartAction}
      />

      {session.restriction && (
        <ModerationBanner
          restriction={session.restriction}
          remainingSeconds={session.remainingSeconds}
          onSubmitAppeal={session.submitAppeal}
          onNavigatePolicy={(page) => {
            setActivePage(page);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        />
      )}

      {activePage === 'home' ? (
        <LandingPage
          onlineCount={session.onlineCount}
          isOnline={session.isOnline}
          wsConnected={session.wsConnected}
          transport={session.transport}
          geo={session.geo}
          restriction={session.restriction}
          selectedRegion={selectedRegion}
          onSelectRegion={setSelectedRegion}
          ageConfirmed={ageConfirmed}
          onToggleAgeConfirmed={setAgeConfirmed}
          onStartChat={handleStartChat}
          onNavigate={(page) => {
            setActivePage(page);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          selectorRef={selectorRef}
          onRequestVideoEntry={handleRequestVideoEntry}
        />
      ) : (
        <PolicyPages
          page={activePage}
          onBack={() => {
            setActivePage('home');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        />
      )}

      <CameraMicPermissionModal
        isOpen={permissionModalOpen}
        permissionState={webrtc.permissionState}
        permissionError={webrtc.permissionError}
        onAllowAndContinue={handleAllowMediaAndContinue}
        onSwitchToText={() => {
          setPermissionModalOpen(false);
          setLaunchVideoAfterPermission(false);
          if (ageConfirmed && !session.restriction) {
            handleStartChat('text');
          }
        }}
        onClose={() => {
          setPermissionModalOpen(false);
          setLaunchVideoAfterPermission(false);
        }}
      />
    </div>
  );
}
