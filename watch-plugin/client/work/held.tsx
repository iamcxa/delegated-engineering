import { useResting } from './resting.ts';
import { useRef, type ReactNode, type RefObject } from 'react';
import { AnsweringProvider } from './answering.tsx';
import { FilesProvider } from './files.tsx';
import { FollowingProvider, useThreads } from './following.tsx';
import { NeedingProvider } from './needing.tsx';
import { ScreenProvider, type Screen } from './parts.tsx';
import { PopUp } from './popups.tsx';
import type { useStack } from './stack.tsx';
import { TakingProvider } from './taking.tsx';
import { RoundProvider } from './waiting-list.tsx';

// What the pane and the pill over the message box have alike: what he sent and wrote, the order of the questions, and
// the one pop-up.
export function Held({
  screen,
  hostId,
  openAgent,
  stacked,
  scrolled,
  over,
  children,
}: {
  screen: Screen;
  hostId: string;
  openAgent?: (agentId: string) => void;
  stacked: ReturnType<typeof useStack>;
  scrolled: RefObject<number>;
  over: RefObject<boolean>;
  children: ReactNode;
}) {
  const { workspaceId } = screen;
  const progress = useRef(new Map<string, import('./view.ts').Positions>()).current;
  const threads = useThreads(hostId, workspaceId);
  const resting = useResting(hostId, workspaceId);
  const { stack, turnTo, back, goOn, keep } = stacked;
  return (
    <ScreenProvider value={{ ...screen, progress }}>
      <AnsweringProvider
        threads={threads.query.data?.rows}
        rounds={threads.tied.rows}
        resting={resting}
        hostId={hostId}
        workspaceId={workspaceId}
        openAgent={openAgent}
      >
        <FollowingProvider threads={threads} workspaceId={workspaceId}>
          <TakingProvider hostId={hostId} workspaceId={workspaceId}>
            <NeedingProvider hostId={hostId} workspaceId={workspaceId}>
              <RoundProvider still={stack.length > 0} over={over}>
                <FilesProvider>
                  {children}
                  <PopUp stack={stack} turnTo={turnTo} back={back} goOn={goOn} keep={keep} scrolled={scrolled} />
                </FilesProvider>
              </RoundProvider>
            </NeedingProvider>
          </TakingProvider>
        </FollowingProvider>
      </AnsweringProvider>
    </ScreenProvider>
  );
}
