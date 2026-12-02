"use client";

import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import {
  BookOpen,
  CalendarClock,
  ClipboardCheck,
  Clock3,
  FilePenLine,
  GraduationCap,
  House,
  Medal,
  Settings,
  UserPlus,
  Users,
} from "lucide-react";
import AdminPanel from "./admin-panel";
import AuthPanel from "./auth-panel";
import MemberDevelopment from "./member-development";
import OnboardingHub from "./onboarding-hub";
import SkillsDashboard from "./skills-dashboard";
import TimeTracker from "./time-tracker";
import { ContentProvider, useContentCatalog } from "./content-context";

const DCAvailability = lazy(() => import("./dc-availability"));
const KnowledgeChecks = lazy(() => import("./knowledge-checks"));
const ContentEditor = lazy(() => import("./content-editor"));
import { getKnowledgeBankForSkill, visibleKnowledgeCatalog, type KnowledgeBank, type KnowledgeCatalogEntry } from "./knowledge-catalog";
import { watchKnowledgeCatalog, watchPublishedBanks } from "./knowledge-firebase";
import {
  allSkills as bundledSkills,
  getSkillResources,
  statusLabels,
  statusOrder,
  type ProjectBrief,
  type Skill,
  type SkillStatus,
} from "./data";
import {
  addEndorsement,
  readableFirebaseError,
  removeDemonstrationRequest,
  removeEndorsement,
  removeSelfReportedSkill,
  requestSkillDemonstration,
  restoreDemonstrationRequest,
  restoreSelfReportedSkill,
  saveProgress,
  saveSelfReportedSkill,
  signOutCurrentUser,
  watchAuthSession,
  watchDemonstrationRequests,
  watchEndorsements,
  watchMemberSelfReportedSkills,
  watchMemberSkillCredentials,
  watchProgress,
  watchSkillAssignments,
  watchStudentWorkers,
  type AuthSession,
  type CredentialLevel,
  type DemonstrationRequest,
  type Endorsement,
  type SelfReportedSkill,
  type SkillAssignment,
  type SkillCredential,
  type UserProfile,
} from "./firebase";

type Role = "mentee" | "mentor" | "director" | "guest";
type View = "overview" | "projects" | string;
type BrandGuideId = "digital-corps" | "bsu-academics" | "bsu-athletics" | "tad";
type UndoAction = {
  message: string;
  run: () => Promise<void>;
};
type TutorialFilter = SkillStatus | "all" | "assigned" | "incomplete";
type TourStep = {
  target: string;
  view: View;
  title: string;
  description: string;
};
type TourGeometry = {
  spotlight: { top: number; left: number; width: number; height: number };
  callout: { top: number; left: number };
  arrow: "arrow-left" | "arrow-down";
};

const SELF_TRACKING_ID = "__self__";

const defaultStatuses = Object.fromEntries(
  bundledSkills.map((item) => [item.id, "not-started"]),
) as Record<string, SkillStatus>;

const defaultEndorsements = Object.fromEntries(
  bundledSkills.map((item) => [item.id, 0]),
) as Record<string, number>;

const iconForArea: Record<string, string> = {
  onboarding: "01",
  "content-creation": "02",
  "social-marketing": "03",
  leadership: "04",
};

const searchStopWords = new Set(["a", "an", "and", "for", "of", "or", "the", "to"]);

function ProductTour({
  steps,
  stepIndex,
  onBack,
  onNext,
  onClose,
}: {
  steps: TourStep[];
  stepIndex: number;
  onBack: () => void;
  onNext: () => void;
  onClose: () => void;
}) {
  const [geometry, setGeometry] = useState<TourGeometry | null>(null);
  const step = steps[stepIndex];

  useEffect(() => {
    let frame = 0;
    const measure = () => {
      const targets = Array.from(document.querySelectorAll<HTMLElement>(`[data-tour="${step.target}"]`));
      const target = targets.find((element) => {
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && getComputedStyle(element).visibility !== "hidden";
      });
      if (!target) {
        setGeometry(null);
        return;
      }
      target.scrollIntoView({ block: "nearest", inline: "center" });
      frame = requestAnimationFrame(() => {
        const rect = target.getBoundingClientRect();
        const mobile = window.innerWidth <= 760;
        const calloutWidth = Math.min(390, window.innerWidth - 32);
        const calloutHeight = mobile ? 260 : 250;
        const top = mobile
          ? Math.max(16, Math.min(rect.top - calloutHeight - 20, window.innerHeight - calloutHeight - 16))
          : Math.max(16, Math.min(rect.top, window.innerHeight - calloutHeight - 16));
        const left = mobile
          ? Math.max(16, (window.innerWidth - calloutWidth) / 2)
          : Math.max(16, Math.min(rect.right + 22, window.innerWidth - calloutWidth - 16));
        setGeometry({
          spotlight: {
            top: Math.max(4, rect.top - 6),
            left: Math.max(4, rect.left - 6),
            width: Math.min(window.innerWidth - 8, rect.width + 12),
            height: rect.height + 12,
          },
          callout: { top, left },
          arrow: mobile ? "arrow-down" : "arrow-left",
        });
      });
    };
    const firstFrame = requestAnimationFrame(measure);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      cancelAnimationFrame(firstFrame);
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [step.target]);

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);

  if (!geometry) return null;
  return (
    <div className="product-tour-layer" aria-live="polite">
      <div className="product-tour-spotlight" style={geometry.spotlight} aria-hidden="true" />
      <section className={`product-tour-callout ${geometry.arrow}`} style={geometry.callout} role="dialog" aria-modal="true" aria-labelledby="product-tour-title">
        <span className="product-tour-progress">Step {stepIndex + 1} of {steps.length}</span>
        <h2 id="product-tour-title">{step.title}</h2>
        <p>{step.description}</p>
        <div className="product-tour-actions">
          <button type="button" className="product-tour-skip" onClick={onClose}>Exit tour</button>
          <div>
            {stepIndex > 0 ? <button type="button" className="product-tour-back" onClick={onBack}>← Back</button> : null}
            <button type="button" className="product-tour-next" onClick={onNext}>{stepIndex === steps.length - 1 ? "Finish" : "Next →"}</button>
          </div>
        </div>
      </section>
    </div>
  );
}

const normalizeSearchToken = (token: string) =>
  token.endsWith("ing") && token.length > 5 ? token.slice(0, -3) : token;

const getSearchTokens = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter((token) => token && !searchStopWords.has(token))
    .map(normalizeSearchToken);

const brandGuides = [
  { id: "digital-corps", name: "Digital Corps", label: "Available", enabled: true },
  { id: "bsu-academics", name: "BSU Academics", label: "Available", enabled: true },
  { id: "bsu-athletics", name: "BSU Athletics", label: "Identity assets", enabled: true },
  { id: "tad", name: "TAD · Technology, Art & Design", label: "Available", enabled: true },
] as const;

const athleticsAssets = [
  { src: "/brand/bsu-athletics/football.jpg", label: "Historic football photograph" },
  { src: "/brand/bsu-athletics/img-1970s-womens-field-hockey2.jpg", label: "1970s women’s field hockey photograph" },
  { src: "/brand/bsu-athletics/istock-498506367.jpg", label: "Volleyball athlete photograph" },
] as const;

function ExternalArrow() {
  return <span aria-hidden="true">↗</span>;
}

function CheckMark() {
  return <span aria-hidden="true">✓</span>;
}

type DownloadAsset = {
  title: string;
  description: string;
  format: string;
  kind: string;
  href: string;
};

function AssetLibrary({ title, description, assets }: { title: string; description: string; assets: readonly DownloadAsset[] }) {
  return (
    <section className="asset-library">
      <div className="section-title"><div><span className="eyebrow">Practice project toolkit</span><h2>{title}</h2><p>{description}</p></div><span className="asset-total">{assets.length} downloads</span></div>
      <div className="asset-download-grid">
        {assets.map((asset, index) => (
          <article key={asset.href}>
            <div className="asset-kind"><span>{String(index + 1).padStart(2, "0")}</span><b>{asset.kind}</b></div>
            <h3>{asset.title}</h3>
            <p>{asset.description}</p>
            <footer><span>{asset.format}</span><a href={asset.href} download target={asset.href.startsWith("https://") ? "_blank" : undefined} rel="noreferrer" aria-label={`Download ${asset.title}`}>Download <b>↓</b></a></footer>
          </article>
        ))}
      </div>
    </section>
  );
}

function SkillResource({ item }: { item: Skill }) {
  const resources = getSkillResources(item);
  return (
    <div className="skill-resources">
      {resources.length ? (
        <div className="skill-resource-links">
          {resources.map((resource) => (
            <a key={resource.href} className="resource-link" href={resource.href} target="_blank" rel="noreferrer">
              {resource.label} <ExternalArrow />
            </a>
          ))}
        </div>
      ) : <span className="resource-note">Practice activity</span>}
      {item.resourceNote ? <p className="skill-resource-context">{item.resourceNote}</p> : null}
    </div>
  );
}

function ProgressRing({
  completed,
  total,
  verifiedSkills,
}: {
  completed: number;
  total: number;
  verifiedSkills: number;
}) {
  const tutorialsPerLevel = 25;
  const verificationsPerLevel = 5;
  const levelCount = Math.max(1, Math.ceil(total / tutorialsPerLevel));
  const tutorialLevelsComplete = completed >= total
    ? levelCount
    : Math.floor(completed / tutorialsPerLevel);
  const verificationLevelsComplete = Math.floor(
    verifiedSkills / verificationsPerLevel,
  );
  const levelsAchieved = Math.min(
    levelCount,
    tutorialLevelsComplete,
    verificationLevelsComplete,
  );
  const journeyComplete = levelsAchieved >= levelCount;
  const level = journeyComplete ? levelCount : levelsAchieved + 1;
  const tutorialStart = (level - 1) * tutorialsPerLevel;
  const tutorialGoal = Math.min(tutorialsPerLevel, total - tutorialStart);
  const tutorialsThisLevel = journeyComplete
    ? tutorialGoal
    : Math.min(tutorialGoal, Math.max(0, completed - tutorialStart));
  const verificationStart = (level - 1) * verificationsPerLevel;
  const verificationsThisLevel = journeyComplete
    ? verificationsPerLevel
    : Math.min(
        verificationsPerLevel,
        Math.max(0, verifiedSkills - verificationStart),
      );
  const tutorialPercent = tutorialGoal
    ? (tutorialsThisLevel / tutorialGoal) * 100
    : 0;
  const verificationPercent =
    (verificationsThisLevel / verificationsPerLevel) * 100;
  const centerMessage = journeyComplete
    ? "all levels achieved"
    : levelsAchieved
      ? `${levelsAchieved} level${levelsAchieved === 1 ? "" : "s"} achieved`
      : "complete both rings";

  return (
    <div
      className="progress-module"
      role="img"
      aria-label={`Learning level ${level}. Silver ring: ${tutorialsThisLevel} of ${tutorialGoal} tutorials. Orange ring: ${verificationsThisLevel} of ${verificationsPerLevel} uniquely endorsed or faculty-verified skills.`}
    >
      <div
        className="progress-ring"
        style={{
          "--tutorial-progress": `${tutorialPercent * 3.6}deg`,
          "--verification-progress": `${verificationPercent * 3.6}deg`,
        } as React.CSSProperties}
      >
        <div className="progress-ring-inner">
          <div className="progress-ring-center">
            <span className="progress-ring-label">
              <span>Learning</span>
              <span>Level</span>
            </span>
            <strong>{level}</strong>
            <small>{centerMessage}</small>
          </div>
        </div>
      </div>
      <div className="progress-ring-key" aria-hidden="true">
        <span><i className="key-tutorials" />Tutorials · {tutorialsThisLevel}/{tutorialGoal}</span>
        <span><i className="key-verifications" />Verified skills · {verificationsThisLevel}/{verificationsPerLevel}</span>
        <b>{journeyComplete ? "All tutorial levels complete" : `Complete both rings to achieve Level ${level}`}</b>
      </div>
    </div>
  );
}

function EndorsementStack({ count }: { count: number }) {
  if (!count) return <span className="no-endorsements">No endorsements yet</span>;
  return (
    <div className="endorsement-stack" aria-label={`${count} mentor endorsement${count === 1 ? "" : "s"}`}>
      <span>MK</span>
      {count > 1 ? <span>JT</span> : null}
      {count > 2 ? <span>+{count - 2}</span> : null}
      <b>{count} endorsed</b>
    </div>
  );
}

function ProjectModal({ project, onClose }: { project: ProjectBrief; onClose: () => void }) {
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
      <article
        className="project-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="project-modal-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className={`project-modal-header accent-${project.accent}`}>
          <div>
            <span className="eyebrow">{project.discipline}</span>
            <h2 id="project-modal-title">{project.title}</h2>
            <p>{project.kicker}</p>
          </div>
          <button className="close-button" onClick={onClose} aria-label="Close project brief">×</button>
        </header>

        <div className="project-modal-body">
          <p className="project-lead">{project.summary}</p>

          <div className="project-facts">
            <div><span>Timeline</span><strong>{project.timeline}</strong></div>
            <div><span>Format</span><strong>{project.format}</strong></div>
          </div>

          <section>
            <div className="section-heading"><span>01</span><h3>Deliverables</h3></div>
            <ul className="brief-list">{project.deliverables.map((item) => <li key={item}><CheckMark /> {item}</li>)}</ul>
          </section>

          <section>
            <div className="section-heading"><span>02</span><h3>Suggested workflow</h3></div>
            <ol className="workflow-list">{project.workflow.map((item, index) => <li key={item}><span>{String(index + 1).padStart(2, "0")}</span><p>{item}</p></li>)}</ol>
          </section>

          <section>
            <div className="section-heading"><span>03</span><h3>Constraints</h3></div>
            <ul className="constraint-list">{project.constraints.map((item) => <li key={item}>{item}</li>)}</ul>
          </section>

          {project.evaluation ? (
            <section>
              <div className="section-heading"><span>04</span><h3>Evaluation criteria</h3></div>
              <div className="tag-cloud">{project.evaluation.map((item) => <span key={item}>{item}</span>)}</div>
            </section>
          ) : null}

          {project.assets ? (
            <section>
              <div className="section-heading"><span>04</span><h3>Photo pack</h3></div>
              <p className="section-copy">{project.assets.length} reference asset{project.assets.length === 1 ? " is" : "s are"} available for this practice project.</p>
              <div className="asset-grid">
                {project.assets.slice(0, 6).map((asset) => (
                  <img key={asset} src={asset.startsWith("/") || asset.startsWith("https://") ? asset : `/project-assets/orchestra/${asset}`} alt="Practice project reference photograph" />
                ))}
              </div>
            </section>
          ) : null}

          <footer className="modal-footer">
            <a className="primary-button" href={project.briefHref} download target={project.briefHref.startsWith("https://") ? "_blank" : undefined} rel="noreferrer">Download original brief <span>↓</span></a>
            {project.assetHref ? <a className="secondary-button" href={project.assetHref} download>Download photo pack <span>↓</span></a> : null}
          </footer>
        </div>
      </article>
    </div>
  );
}

export default function Tracker() {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authMessage, setAuthMessage] = useState("");
  const [browsing, setBrowsing] = useState(() =>
    /^#availability\/poll\/[a-zA-Z0-9_-]{10,64}$/.test(window.location.hash),
  );

  useEffect(
    () =>
      watchAuthSession(
        (nextSession) => {
          setSession(nextSession);
          setAuthReady(true);
          if (nextSession) {
            setBrowsing(false);
            setAuthMessage("");
          }
        },
        (message) => {
          setAuthMessage(message);
          setAuthReady(true);
        },
      ),
    [],
  );

  if (!authReady) {
    return (
      <main className="auth-loading">
        <img src="/brand/digital-corps-symbol.png" alt="" />
        <span>Connecting to Digital Corps…</span>
      </main>
    );
  }

  if (!session && !browsing) {
    return (
      <AuthPanel
        onBrowse={() => setBrowsing(true)}
        message={authMessage}
        setMessage={setAuthMessage}
      />
    );
  }

  return (
    <ContentProvider session={session}>
      <TrackerWorkspace
        session={session}
        onRequireSignIn={() => setBrowsing(false)}
        onSignOut={async () => {
          await signOutCurrentUser();
          setBrowsing(false);
        }}
      />
    </ContentProvider>
  );
}

function TrackerWorkspace({
  session,
  onRequireSignIn,
  onSignOut,
}: {
  session: AuthSession | null;
  onRequireSignIn: () => void;
  onSignOut: () => Promise<void>;
}) {
  const { learningAreas, allAreasIncludingArchived, allSkills, allSkillsIncludingArchived, projectBriefs, resources, error: contentError } = useContentCatalog();
  const digitalCorpsAssets = resources.filter((item) => item.section === "digital-corps");
  const bsuAcademicAssets = resources.filter((item) => item.section === "bsu-academics");
  const bsuAthleticsDownloadAssets = resources.filter((item) => item.section === "bsu-athletics");
  const tadAssets = resources.filter((item) => item.section === "tad");
  const dcGuide = resources.find((item) => item.id === "digital-corps-digital-corps-branding-guide");
  const academicGuide = resources.find((item) => item.id === "bsu-academics-2020-bsu-brand-guide");
  const athleticsLogos = resources.find((item) => item.id === "bsu-athletics-athletics-logo-package");
  const tadGuide = resources.find((item) => item.id === "tad-tad-branding-guidelines");
  const role: Role = session?.profile.role ?? "guest";
  const [view, setView] = useState<View>(() =>
    window.location.hash.startsWith("#availability") ? "dc-meet" : "overview",
  );
  const [statuses, setStatuses] = useState<Record<string, SkillStatus>>(defaultStatuses);
  const [endorsements, setEndorsements] = useState<Record<string, number>>(defaultEndorsements);
  const [sessionEndorsed, setSessionEndorsed] = useState<string[]>([]);
  const [endorsementRecords, setEndorsementRecords] = useState<Endorsement[]>([]);
  const [credentialRecords, setCredentialRecords] = useState<SkillCredential[]>([]);
  const [selfReportedSkills, setSelfReportedSkills] = useState<SelfReportedSkill[]>([]);
  const [demonstrationRequests, setDemonstrationRequests] = useState<DemonstrationRequest[]>([]);
  const [mentees, setMentees] = useState<UserProfile[]>([]);
  const [selectedMenteeId, setSelectedMenteeId] = useState("");
  const [selectedGroup, setSelectedGroup] = useState("All skills");
  const [tutorialFilter, setTutorialFilter] = useState<TutorialFilter>("all");
  const [query, setQuery] = useState("");
  const [assignmentRecords, setAssignmentRecords] = useState<SkillAssignment[]>([]);
  const [project, setProject] = useState<ProjectBrief | null>(null);
  const [selectedBrandGuide, setSelectedBrandGuide] = useState<BrandGuideId>("digital-corps");
  const [announcement, setAnnouncement] = useState("");
  const [undoAction, setUndoAction] = useState<UndoAction | null>(null);
  const [undoBusy, setUndoBusy] = useState(false);
  const [tourStep, setTourStep] = useState<number | null>(null);
  const [knowledgeSkillId, setKnowledgeSkillId] = useState<string | undefined>();
  const [publishedKnowledgeBanks, setPublishedKnowledgeBanks] = useState<KnowledgeBank[]>([]);
  const [knowledgeCatalogEntries, setKnowledgeCatalogEntries] = useState<KnowledgeCatalogEntry[]>([]);
  const availableKnowledgeBanks = useMemo(() => visibleKnowledgeCatalog(publishedKnowledgeBanks, knowledgeCatalogEntries), [publishedKnowledgeBanks, knowledgeCatalogEntries]);
  const [syncState, setSyncState] = useState<"loading" | "saved" | "guest" | "error">(
    role === "guest" ? "guest" : "loading",
  );

  useEffect(() => {
    setPublishedKnowledgeBanks([]);
    setKnowledgeCatalogEntries([]);
    if (!session?.profile.active || !session.user.emailVerified) return;
    const reportError = (error: string) => setAnnouncement(error);
    const stopBanks = watchPublishedBanks(setPublishedKnowledgeBanks, reportError);
    const stopCatalog = watchKnowledgeCatalog(setKnowledgeCatalogEntries, reportError);
    return () => { stopBanks(); stopCatalog(); };
  }, [session?.profile.uid, session?.profile.active, session?.profile.role, session?.user.emailVerified]);

  useEffect(() => {
    const openSharedPoll = () => {
      if (window.location.hash.startsWith("#availability")) {
        if (!window.dispatchEvent(new Event("dc-central-before-navigate", { cancelable: true }))) return;
        setView("dc-meet");
      }
    };
    window.addEventListener("hashchange", openSharedPoll);
    return () => window.removeEventListener("hashchange", openSharedPoll);
  }, []);

  useEffect(() => {
    if (role !== "mentor" && role !== "director") {
      return;
    }
    return watchStudentWorkers(
      session?.profile.uid ?? "",
      (nextMentees) => {
        setMentees(nextMentees);
        setSelectedMenteeId((current) =>
          (role === "mentor" || role === "director") && current === SELF_TRACKING_ID
            ? current
            : current && nextMentees.some((item) => item.uid === current)
            ? current
            : role === "mentor"
              ? SELF_TRACKING_ID
              : (nextMentees[0]?.uid ?? ""),
        );
      },
      (message) => {
        setAnnouncement(message);
        setSyncState("error");
      },
    );
  }, [role, session?.profile.uid]);

  useEffect(() => {
    if (!session) {
      setAssignmentRecords([]);
      return;
    }
    return watchSkillAssignments(
      session.profile,
      setAssignmentRecords,
      (message) => {
        setAnnouncement(message);
        setSyncState("error");
      },
    );
  }, [session?.profile.uid, session?.profile.role]);

  const targetMenteeId =
    role === "mentee" ||
    ((role === "mentor" || role === "director") &&
      selectedMenteeId === SELF_TRACKING_ID)
      ? (session?.profile.uid ?? "")
      : selectedMenteeId;
  const selectedMentee =
    role === "mentee" ||
    ((role === "mentor" || role === "director") &&
      selectedMenteeId === SELF_TRACKING_ID)
      ? session?.profile
      : mentees.find((item) => item.uid === targetMenteeId);
  const isSelfTracking =
    Boolean(session?.profile.uid) && targetMenteeId === session?.profile.uid;
  const isReviewer = role === "mentor" || role === "director";
  const isReviewingMember = isReviewer && !isSelfTracking;

  useEffect(() => {
    if (!targetMenteeId) {
      const timer = window.setTimeout(() => {
        setStatuses(defaultStatuses);
        setEndorsements(defaultEndorsements);
        setSessionEndorsed([]);
        setEndorsementRecords([]);
        setCredentialRecords([]);
        setSelfReportedSkills([]);
        setDemonstrationRequests([]);
        setSyncState(role === "guest" ? "guest" : "saved");
      }, 0);
      return () => window.clearTimeout(timer);
    }

    const stopProgress = watchProgress(
      targetMenteeId,
      (savedStatuses) => {
        setStatuses({ ...defaultStatuses, ...savedStatuses });
        setSyncState("saved");
      },
      (message) => {
        setAnnouncement(message);
        setSyncState("error");
      },
    );
    const stopEndorsements = watchEndorsements(
      targetMenteeId,
      (records) => {
        setEndorsementRecords(records);
        const counts = { ...defaultEndorsements };
        for (const item of records) {
          counts[item.skillId] = (counts[item.skillId] ?? 0) + 1;
        }
        setEndorsements(counts);
        setSessionEndorsed(
          records
            .filter((item) => item.mentorId === session?.profile.uid)
            .map((item) => item.skillId),
        );
      },
      (message) => {
        setAnnouncement(message);
        setSyncState("error");
      },
    );
    const stopCredentials = watchMemberSkillCredentials(
      targetMenteeId,
      setCredentialRecords,
      (message) => {
        setAnnouncement(message);
        setSyncState("error");
      },
    );
    const stopReports = watchMemberSelfReportedSkills(
      targetMenteeId,
      setSelfReportedSkills,
      (message) => {
        setAnnouncement(message);
        setSyncState("error");
      },
    );
    const stopRequests = session?.profile
      ? watchDemonstrationRequests(
          targetMenteeId,
          session.profile,
          setDemonstrationRequests,
          (message) => {
            setAnnouncement(message);
            setSyncState("error");
          },
        )
      : () => undefined;

    return () => {
      stopProgress();
      stopEndorsements();
      stopCredentials();
      stopReports();
      stopRequests();
    };
  }, [role, session?.profile.uid, targetMenteeId]);

  const completeCount = allSkillsIncludingArchived.filter((item) => statuses[item.id] === "complete").length;
  const readyCount = allSkills.filter((item) => statuses[item.id] === "ready").length;
  const verifiedSkillCount = new Set([
    ...endorsementRecords.map((record) => record.skillId),
    ...credentialRecords.map((record) => record.skillId),
  ]).size;
  const activeArea = learningAreas.find((area) => area.id === view);
  const firstLearningPath = learningAreas.find((area) => area.id === "onboarding")?.id ?? learningAreas[0]?.id ?? "overview";
  const activeGroups = activeArea ? ["All skills", ...new Set(activeArea.skills.map((item) => item.group))] : [];
  useEffect(() => {
    if (activeArea && selectedGroup !== "All skills" && !activeArea.skills.some((item) => item.group === selectedGroup)) setSelectedGroup("All skills");
  }, [activeArea, selectedGroup]);
  const activeAssignmentSkillIds = useMemo(
    () =>
      new Set(
        assignmentRecords
          .filter(
            (assignment) =>
              assignment.assigneeId === targetMenteeId &&
              assignment.status !== "complete",
          )
          .map((assignment) => assignment.skillId),
      ),
    [assignmentRecords, targetMenteeId],
  );
  const brandHero = selectedBrandGuide === "digital-corps"
    ? {
        eyebrow: "Digital Corps standards",
        title: "Digital Corps",
        copy: "Use the official identity system for practice projects across print, social, motion, and environmental work.",
        logo: "/brand/digital-corps-white.png",
        alt: "Digital Corps",
      }
    : selectedBrandGuide === "bsu-academics"
      ? {
          eyebrow: "Bemidji State University",
          title: "Academic Brand",
          copy: "Build university communications with the official academic logo, Evergreen and Snow palette, Whitney and Adobe Garamond type system, and Northwoods visual language.",
          logo: "/brand/bsu-academics/bemidji-state-logo-white.png",
          alt: "Bemidji State University",
        }
      : selectedBrandGuide === "bsu-athletics"
        ? {
            eyebrow: "BSU Athletics collection",
            title: "Athletics Assets",
            copy: "Official Beaver and Bucky identity files live here, while sports imagery remains separated from the BSU academic brand toolkit.",
            logo: "/brand/bsu-athletics/bsu-beaver-logo.png",
            alt: "BSU Beaver athletics logo",
          }
        : {
            eyebrow: "Technology, Art & Design",
            title: "TAD Brand",
            copy: "Use the 2024 TAD system for School of Technology, Art & Design projects, with the supplied logo suite, Futura PT typography, pillar colors, and accessible black text.",
            logo: "/brand/tad/tad-school-white.png",
            alt: "School of Technology, Art and Design",
          };

  const visibleSkills = useMemo(() => {
    if (!activeArea) return [];
    const tokens = getSearchTokens(query);
    const searchingAllPaths = tokens.length > 0;
    const sourceSkills = searchingAllPaths ? allSkills : activeArea.skills;
    return sourceSkills.filter((item) => {
      const matchesGroup = searchingAllPaths || selectedGroup === "All skills" || item.group === selectedGroup;
      const area = learningAreas.find((candidate) => candidate.id === item.area);
      const searchableText = getSearchTokens(
        `${item.title} ${item.group} ${item.searchTerms?.join(" ") ?? ""} ${area?.name ?? ""} ${area?.shortName ?? ""}`,
      ).join(" ");
      const matchesQuery = !searchingAllPaths || tokens.every((token) => searchableText.includes(token));
      const itemStatus = statuses[item.id] ?? "not-started";
      const matchesStatus =
        tutorialFilter === "all" ||
        (tutorialFilter === "assigned" && activeAssignmentSkillIds.has(item.id)) ||
        (tutorialFilter === "incomplete" && itemStatus !== "complete") ||
        tutorialFilter === itemStatus;
      return matchesGroup && matchesQuery && matchesStatus;
    });
  }, [activeArea, activeAssignmentSkillIds, allSkills, learningAreas, query, selectedGroup, statuses, tutorialFilter]);

  const setActiveView = (next: View) => {
    if (!window.dispatchEvent(new Event("dc-central-before-navigate", { cancelable: true }))) return false;
    setView(next);
    if (next === "dc-meet") {
      if (!window.location.hash.startsWith("#availability")) {
        window.location.hash = "availability";
      }
    } else if (window.location.hash.startsWith("#availability")) {
      window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
    }
    setSelectedGroup("All skills");
    setTutorialFilter("all");
    setQuery("");
    return true;
  };

  const tourSteps = useMemo<TourStep[]>(() => {
    const steps: TourStep[] = [
      { target: "overview", view: "overview", title: "Home dashboard", description: "Start here for a quick view of tutorial progress, badges awaiting review, verified skills, and your next useful action." },
      { target: "start", view: "new-hire-onboarding", title: "Start and member profile", description: "New hires use Start for the onboarding agenda, account guidance, uniforms, team resources, and the member profile managers use to build teams." },
      { target: "learn", view: firstLearningPath, title: "Tutorial learning paths", description: "Learn contains every tutorial. Choose a path, search or filter the list, open the training link, and record your own progress on each tutorial." },
      { target: "projects", view: "projects", title: "Practice projects", description: "Projects turn tutorials into portfolio-style work. Open a brief, download its resources, and use it to practice a real Digital Corps workflow." },
      { target: "brand", view: "brand-guides", title: "Brand guides and assets", description: "Brand contains the official Digital Corps, BSU, Athletics, and TAD guidance and downloadable production files. Check it before designing for a campus identity." },
    ];
    if (session) {
      steps.push(
        { target: "hours", view: "time-clock", title: "Work-hour tracking", description: "Hours runs a live clock with seconds. Start and stop it while you work, or add and correct an entry when you forgot the clock or left it running." },
        { target: "assigned", view: "member-development", title: "Assignments and badges", description: "Find work assigned to you, self-report Silver or Gold skill status, request a review, and see whether a mentor has verified an endorsement." },
        { target: "team", view: "skills-dashboard", title: role === "mentee" ? "Find a mentor" : "Team skills directory", description: role === "mentee" ? "Browse every mentor’s reported and verified skills so you know who can help, demonstrate a process, or review your work." : "Filter members by interests and skill levels to find people for jobs, training, and collaboration." },
        { target: "meet", view: "dc-meet", title: "Schedule with DC Meet", description: "Create availability polls, share a unique link with members or guests, compare responses, and select the final meeting time." },
      );
    }
    return steps;
  }, [firstLearningPath, role, session]);

  const moveTour = (nextIndex: number) => {
    if (nextIndex < 0) return;
    if (nextIndex >= tourSteps.length) {
      setTourStep(null);
      return;
    }
    if (!setActiveView(tourSteps[nextIndex].view)) return;
    setTourStep(nextIndex);
  };

  const startTour = () => moveTour(0);

  const advanceStatus = async (item: Skill) => {
    if (!isSelfTracking || !targetMenteeId) return;
    const current = statuses[item.id] ?? "not-started";
    const next = statusOrder[(statusOrder.indexOf(current) + 1) % statusOrder.length];
    const nextStatuses = { ...statuses, [item.id]: next };
    setStatuses(nextStatuses);
    setAnnouncement(`${item.title} marked ${statusLabels[next]}.`);
    setSyncState("loading");
    try {
      await saveProgress(targetMenteeId, nextStatuses);
      setSyncState("saved");
      const previousStatuses = statuses;
      const menteeId = targetMenteeId;
      setUndoAction({
        message: `${item.title} changed to ${statusLabels[next]}.`,
        run: async () => {
          await saveProgress(menteeId, previousStatuses);
          setStatuses(previousStatuses);
          setSyncState("saved");
          setAnnouncement(`${item.title} was restored to ${statusLabels[current]}.`);
        },
      });
    } catch (error) {
      setStatuses(statuses);
      setAnnouncement(readableFirebaseError(error));
      setSyncState("error");
    }
  };

  const setSelfReportedBadge = async (
    item: Skill,
    level: CredentialLevel,
  ) => {
    if (!isSelfTracking || !session?.profile) return;
    const existing = selfReportedSkills.find(
      (report) => report.skillId === item.id,
    );
    if (existing?.level === level) return;
    try {
      const id = await saveSelfReportedSkill(
        session.profile,
        item.id,
        level,
        existing?.evidence ?? "",
      );
      setAnnouncement(
        `${item.title} is now self-reported as ${level}. It remains unverified until a mentor or faculty director confirms it.`,
      );
      setUndoAction({
        message: existing
          ? `${item.title} changed to self-reported ${level}.`
          : `${item.title} self-reported as ${level}.`,
        run: existing
          ? () => restoreSelfReportedSkill(existing)
          : () => removeSelfReportedSkill(id),
      });
    } catch (error) {
      setAnnouncement(readableFirebaseError(error));
      setSyncState("error");
    }
  };

  const clearSelfReportedBadge = async (item: Skill) => {
    if (!isSelfTracking) return;
    const existing = selfReportedSkills.find(
      (report) => report.skillId === item.id,
    );
    if (!existing) return;
    try {
      await removeSelfReportedSkill(existing.id);
      setAnnouncement(`The self-reported badge for ${item.title} was cleared.`);
      setUndoAction({
        message: `Self-reported ${existing.level} badge cleared from ${item.title}.`,
        run: () => restoreSelfReportedSkill(existing),
      });
    } catch (error) {
      setAnnouncement(readableFirebaseError(error));
      setSyncState("error");
    }
  };

  const endorse = async (item: Skill) => {
    if (
      role !== "mentor" ||
      !session?.profile ||
      !targetMenteeId ||
      !["ready", "complete"].includes(statuses[item.id]) &&
      !selfReportedSkills.some((report) => report.skillId === item.id)
    ) return;
    try {
      const existing = endorsementRecords.find(
        (record) =>
          record.skillId === item.id &&
          record.mentorId === session.profile.uid,
      );
      if (existing) {
        await removeEndorsement(existing.id);
        setAnnouncement(`Your endorsement for ${item.title} was removed.`);
        const menteeId = targetMenteeId;
        const mentor = session.profile;
        setUndoAction({
          message: `Endorsement removed from ${item.title}.`,
          run: async () => {
            await addEndorsement(menteeId, item.id, mentor);
            setAnnouncement(`Your endorsement for ${item.title} was restored.`);
          },
        });
      } else {
        const endorsementId = await addEndorsement(
          targetMenteeId,
          item.id,
          session.profile,
        );
        setAnnouncement(`You endorsed ${item.title}.`);
        setUndoAction({
          message: `You endorsed ${item.title}.`,
          run: async () => {
            await removeEndorsement(endorsementId);
            setAnnouncement(`Your endorsement for ${item.title} was undone.`);
          },
        });
      }
    } catch (error) {
      setAnnouncement(readableFirebaseError(error));
      setSyncState("error");
    }
  };

  const toggleDemonstrationRequest = async (item: Skill) => {
    if (
      role !== "mentor" ||
      !session?.profile ||
      !selectedMentee ||
      isSelfTracking
    ) return;
    const existing = demonstrationRequests.find(
      (request) =>
        request.skillId === item.id &&
        request.mentorId === session.profile.uid,
    );
    try {
      if (existing) {
        await removeDemonstrationRequest(existing.id);
        setAnnouncement(`The demonstration request for ${item.title} was canceled.`);
        setUndoAction({
          message: `Demonstration request canceled for ${item.title}.`,
          run: async () => {
            await restoreDemonstrationRequest(existing);
            setAnnouncement(`The demonstration request for ${item.title} was restored.`);
          },
        });
      } else {
        const id = await requestSkillDemonstration(
          selectedMentee,
          item.id,
          session.profile,
        );
        setAnnouncement(
          `${selectedMentee.displayName} was asked to demonstrate ${item.title}.`,
        );
        setUndoAction({
          message: `Demonstration requested for ${item.title}.`,
          run: async () => {
            await removeDemonstrationRequest(id);
            setAnnouncement(`The demonstration request for ${item.title} was undone.`);
          },
        });
      }
    } catch (error) {
      setAnnouncement(readableFirebaseError(error));
      setSyncState("error");
    }
  };

  const undoLastAction = async () => {
    if (!undoAction || undoBusy) return;
    const action = undoAction;
    setUndoBusy(true);
    try {
      await action.run();
      setUndoAction(null);
    } catch (error) {
      setAnnouncement(readableFirebaseError(error));
      setSyncState("error");
    } finally {
      setUndoBusy(false);
    }
  };

  const displayName = session?.profile.displayName ?? "Guest visitor";
  const initials = displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("") || "DC";
  const roleLabel =
    role === "mentee"
      ? "Student mentee"
      : role === "mentor"
        ? "Student mentor"
        : role === "director"
          ? "Faculty director"
          : "Public resources";

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand-lockup">
          <img src="/brand/digital-corps-white.png" alt="Digital Corps" />
          <div><strong>DC Central</strong><span>Learn · Work · Connect</span></div>
        </div>

        <nav aria-label="Primary navigation">
          <p className="nav-label">Workspace</p>
          <button data-tour="overview" className={view === "overview" ? "active" : ""} onClick={() => setActiveView("overview")}>
            <span className="nav-index" aria-hidden="true"><House /></span><span>Overview</span>
          </button>
          <button data-tour="start" className={view === "new-hire-onboarding" ? "active" : ""} onClick={() => setActiveView("new-hire-onboarding")}>
            <span className="nav-index" aria-hidden="true"><UserPlus /></span><span>New hire start</span>
          </button>
          <button data-tour="projects" className={view === "projects" ? "active" : ""} onClick={() => setActiveView("projects")}>
            <span className="nav-index" aria-hidden="true"><ClipboardCheck /></span><span>Practice projects</span><em>{projectBriefs.length}</em>
          </button>
          <button data-tour="brand" className={view === "brand-guides" ? "active" : ""} onClick={() => setActiveView("brand-guides")}>
            <span className="nav-index" aria-hidden="true"><BookOpen /></span><span>Brand guides</span><em>{brandGuides.length}</em>
          </button>
          {session ? (
            <button data-tour="hours" className={view === "time-clock" ? "active" : ""} onClick={() => setActiveView("time-clock")}>
              <span className="nav-index" aria-hidden="true"><Clock3 /></span><span>Time clock</span>
            </button>
          ) : null}
          {session ? (
            <button data-tour="meet" className={view === "dc-meet" ? "active" : ""} onClick={() => setActiveView("dc-meet")}>
              <span className="nav-index" aria-hidden="true"><CalendarClock /></span><span>DC Meet</span>
            </button>
          ) : null}
          {session ? (
            <button data-tour="assigned" className={view === "member-development" ? "active" : ""} onClick={() => setActiveView("member-development")}>
              <span className="nav-index" aria-hidden="true"><Medal /></span><span>Assignments & badges</span>
            </button>
          ) : null}
          {session ? (
            <button className={view === "knowledge-checks" ? "active" : ""} onClick={() => { if (setActiveView("knowledge-checks")) setKnowledgeSkillId(undefined); }}>
              <span className="nav-index" aria-hidden="true"><ClipboardCheck /></span><span>Knowledge checks</span>
            </button>
          ) : null}
          {session ? (
            <button data-tour="team" className={view === "skills-dashboard" ? "active" : ""} onClick={() => setActiveView("skills-dashboard")}>
              <span className="nav-index" aria-hidden="true"><Users /></span><span>{role === "mentee" ? "Mentor skills" : "Team directory"}</span>
            </button>
          ) : null}
          {role === "director" ? (
            <button className={view === "admin" ? "active" : ""} onClick={() => setActiveView("admin")}>
              <span className="nav-index" aria-hidden="true"><Settings /></span><span>Accounts & records</span>
            </button>
          ) : null}

          {role === "director" ? (
            <button className={view === "content-editor" ? "active" : ""} onClick={() => setActiveView("content-editor")}>
              <span className="nav-index" aria-hidden="true"><FilePenLine /></span><span>Content editor</span>
            </button>
          ) : null}

          <p className="nav-label">Learning paths</p>
          {learningAreas.map((area, areaIndex) => (
            <button data-tour={area.id === firstLearningPath ? "learn" : undefined} key={area.id} className={view === area.id ? "active" : ""} onClick={() => setActiveView(area.id)}>
              <span className="nav-index">{iconForArea[area.id] ?? String(areaIndex + 1).padStart(2, "0")}</span><span>{area.shortName}</span>
              <em>{area.skills.length}</em>
            </button>
          ))}
        </nav>

        <div className="sidebar-card">
          <span className="spark">✦</span>
          <div><strong>Mentor tip</strong><p>Endorse the demonstrated skill, not just tutorial completion.</p></div>
        </div>

        <p className="sidebar-foot">Digital Corps · Bemidji State University</p>
      </aside>

      <main className="main-panel">
        <header className="topbar">
          <button className="mobile-brand" onClick={() => setActiveView("overview")} aria-label="Digital Corps home">
            <img src="/brand/digital-corps-symbol.png" alt="" />
          </button>
          {isReviewer ? (
            <label className="mentee-picker">
              <span>{isSelfTracking ? "Tracking" : "Reviewing"}</span>
              <select
                value={selectedMenteeId}
                onChange={(event) => setSelectedMenteeId(event.target.value)}
                aria-label="Choose your badges or a student member to review"
              >
                {role === "mentor" || role === "director" ? (
                  <option value={SELF_TRACKING_ID}>
                    {role === "director" ? "My private test badges & tutorials" : "My badges & tutorials"}
                  </option>
                ) : null}
                {role === "director" && !mentees.length ? <option value="">No activated student members</option> : null}
                {mentees.map((mentee) => (
                  <option value={mentee.uid} key={mentee.uid}>
                    {mentee.displayName} · {mentee.role === "mentor" ? "Mentor" : "Mentee"}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <span className="actual-role">{roleLabel}</span>
          )}
          <span className={`save-state save-${syncState}`}>
            {syncState === "loading"
              ? "Syncing…"
              : syncState === "saved"
                ? "Saved to Firebase"
                : syncState === "guest"
                  ? "Browsing only"
                  : "Sync problem"}
          </span>
          <div className="topbar-actions">
            {session ? (
              <>
                <div className="user-chip"><span>{initials}</span><div><strong>{displayName}</strong><small>{roleLabel}</small></div></div>
                <button className="sign-out-button" onClick={() => { if (window.dispatchEvent(new Event("dc-central-before-navigate", { cancelable: true }))) void onSignOut(); }}>Sign out</button>
              </>
            ) : (
              <button className="sign-in-button" onClick={onRequireSignIn}>Sign in to track progress</button>
            )}
          </div>
        </header>

        <div className="content-wrap">
          {contentError && session ? <p className="time-message" role="alert">Content updates could not load. Bundled resources remain available. {contentError}</p> : null}
          {!activeArea && allAreasIncludingArchived.some((area) => area.id === view) ? <section className="empty-state"><h2>This learning path is archived</h2><p>Your saved progress is retained. Choose an available learning path from Learn, or ask a faculty director about this path.</p><button className="primary-button" type="button" onClick={() => setActiveView(learningAreas[0]?.id ?? "overview")}>Browse available tutorials</button></section> : null}
          {view === "overview" ? (
            <>
              <section className="hero-card">
                <div className="hero-copy">
                  <span className="eyebrow">
                    {isSelfTracking
                      ? "Your learning dashboard"
                      : isReviewingMember
                        ? `${role === "director" ? "Director" : "Mentor"} endorsement desk`
                        : "Public Digital Corps resources"}
                  </span>
                  <h1>
                    {isSelfTracking
                      ? "Make progress visible."
                      : isReviewingMember
                        ? "Recognize skills in action."
                        : "Explore the learning paths."}
                  </h1>
                  <p>
                    {isSelfTracking
                      ? "Complete tutorials to fill the silver ring, then request reviews so endorsed skills fill the orange ring and unlock each learning level."
                      : isReviewingMember
                        ? selectedMentee
                          ? `Review ${selectedMentee.displayName}'s progress and endorse skills you have personally seen demonstrated.`
                          : "Activated student members will appear here for review."
                        : "Browse tutorials, practice projects, and official brand resources. Sign in to save progress."}
                  </p>
                  <div className="hero-actions">
                    <button className="primary-button" onClick={() => setActiveView(isSelfTracking && learningAreas.some((area) => area.id === "content-creation") ? "content-creation" : firstLearningPath)}>
                      {isSelfTracking
                        ? "Continue learning"
                        : isReviewingMember
                          ? `Review ${readyCount} ready skills`
                          : "Browse learning paths"} <span>→</span>
                    </button>
                    <button className="secondary-button" onClick={() => setActiveView("projects")}>Browse projects</button>
                  </div>
                </div>
                <ProgressRing
                  completed={completeCount}
                  total={allSkillsIncludingArchived.length}
                  verifiedSkills={verifiedSkillCount}
                />
                <div className="hero-pattern" aria-hidden="true" />
              </section>

              <section className="stat-grid" aria-label="Progress summary">
                <article><span className="stat-icon green">✓</span><div><strong>{completeCount}</strong><span>Tutorials completed</span></div><small>of {allSkillsIncludingArchived.length}</small></article>
                <article><span className="stat-icon orange">◎</span><div><strong>{readyCount}</strong><span>Ready for review</span></div><small>mentor queue</small></article>
                <article><span className="stat-icon mint">✦</span><div><strong>{verifiedSkillCount}</strong><span>Verified skills</span></div><small>endorsed or faculty confirmed</small></article>
              </section>

              {isReviewingMember ? (
                <section className="dashboard-section">
                  <div className="section-title"><div><span className="eyebrow">Review queue</span><h2>Ready for your endorsement</h2></div><button onClick={() => setActiveView("content-creation")}>View all →</button></div>
                  <div className="review-list">
                    {allSkills.filter((item) => statuses[item.id] === "ready").slice(0, 5).map((item) => (
                      <article key={item.id}>
                        <div className="student-avatar">
                          {selectedMentee?.displayName
                            .split(/\s+/)
                            .slice(0, 2)
                            .map((part) => part[0])
                            .join("")
                            .toUpperCase() || "DC"}
                        </div>
                        <div className="review-copy"><strong>{item.title}</strong><span>{selectedMentee?.displayName ?? "No mentee selected"} · {item.group}</span></div>
                        <span className="ready-pill">Ready for review</span>
                        {role === "mentor" ? (
                          <button className={sessionEndorsed.includes(item.id) ? "endorsed" : "endorse-button"} onClick={() => void endorse(item)}>
                            {sessionEndorsed.includes(item.id) ? "Endorsed ✓" : "Endorse skill"}
                          </button>
                        ) : <span className="director-review-label">Director view</span>}
                      </article>
                    ))}
                    {!allSkills.some((item) => statuses[item.id] === "ready") ? (
                      <div className="empty-state"><strong>No skills awaiting review</strong><p>{selectedMentee ? `${selectedMentee.displayName} has not marked a skill ready yet.` : "No activated student members are available yet."}</p></div>
                    ) : null}
                  </div>
                </section>
              ) : (
                <section className="dashboard-section">
                  <div className="section-title"><div><span className="eyebrow">Learning paths</span><h2>Pick up where you left off</h2></div></div>
                  <div className="path-grid">
                    {learningAreas.map((area) => {
                      const areaComplete = area.skills.filter((item) => statuses[item.id] === "complete").length;
                      const areaPercent = Math.round((areaComplete / area.skills.length) * 100);
                      return (
                        <button key={area.id} className="path-card" onClick={() => setActiveView(area.id)}>
                          <span className="path-number">{iconForArea[area.id]}</span>
                          <span className="eyebrow">{area.eyebrow}</span>
                          <strong>{area.name}</strong>
                          <p>{area.description}</p>
                          <span className="path-progress"><i style={{ width: `${areaPercent}%` }} /></span>
                          <small>{areaComplete} of {area.skills.length} complete <b>{areaPercent}%</b></small>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              <section className="dashboard-section">
                <div className="section-title"><div><span className="eyebrow">Applied learning</span><h2>Practice with a real brief</h2></div><button onClick={() => setActiveView("projects")}>All projects →</button></div>
                <div className="featured-projects">
                  {projectBriefs.slice(0, 3).map((item) => (
                    <button key={item.id} className={`mini-project accent-${item.accent}`} onClick={() => setProject(item)}>
                      <span>{item.discipline}</span><strong>{item.title}</strong><p>{item.kicker}</p><em>Open brief →</em>
                    </button>
                  ))}
                </div>
              </section>
            </>
          ) : null}

          {view === "admin" && role === "director" && session ? (
            <AdminPanel currentDirector={session.profile} />
          ) : null}

          {view === "content-editor" && role === "director" && session ? (
            <Suspense fallback={<p className="empty-state">Opening content editor…</p>}>
              <ContentEditor session={session} />
            </Suspense>
          ) : null}

          {view === "new-hire-onboarding" ? (
            <OnboardingHub session={session} onRequireSignIn={onRequireSignIn} onStartTour={startTour} />
          ) : null}

          {view === "time-clock" && session ? (
            <TimeTracker session={session} />
          ) : null}

          {view === "dc-meet" ? (
            <Suspense fallback={<p className="empty-state">Opening DC Meet…</p>}>
              <DCAvailability session={session} />
            </Suspense>
          ) : null}

          {view === "member-development" && session ? (
            <MemberDevelopment session={session} onOpenSkill={setActiveView} />
          ) : null}

          {view === "knowledge-checks" && session ? (
            <Suspense fallback={<p className="empty-state">Opening knowledge checks…</p>}>
              <KnowledgeChecks key={`${session.profile.uid}_${knowledgeSkillId ?? "all"}`} session={session} initialSkillId={knowledgeSkillId} onOpenSkill={(skillId) => {
                const skill = allSkillsIncludingArchived.find((item) => item.id === skillId);
                if (skill) setActiveView(skill.area);
              }} />
            </Suspense>
          ) : null}

          {view === "skills-dashboard" && session ? (
            <SkillsDashboard session={session} />
          ) : null}

          {activeArea ? (
            <>
              <nav className="mobile-path-switcher" aria-label="Choose a learning path">
                {learningAreas.map((area) => (
                  <button
                    type="button"
                    key={area.id}
                    className={area.id === activeArea.id ? "active" : ""}
                    onClick={() => setActiveView(area.id)}
                  >
                    <span>{iconForArea[area.id]}</span>
                    <strong>{area.shortName}</strong>
                    <small>{area.skills.length}</small>
                  </button>
                ))}
              </nav>

              <section className="track-heading">
                <div><span className="eyebrow">{activeArea.eyebrow}</span><h1>{activeArea.name}</h1><p>{activeArea.description}</p></div>
                <div className="track-count"><strong>{activeArea.skills.filter((item) => statuses[item.id] === "complete").length}</strong><span>of {activeArea.skills.length}<br />complete</span></div>
              </section>

              <div className="track-toolbar">
                <label className="tutorial-category-filter">
                  <span>Skill category</span>
                  <select
                    value={selectedGroup}
                    onChange={(event) => setSelectedGroup(event.target.value)}
                    aria-label="Filter tutorials by skill category"
                    disabled={Boolean(query.trim())}
                    aria-describedby={query.trim() ? "tutorial-search-scope" : undefined}
                  >
                    {activeGroups.map((group) => <option key={group} value={group}>{group}</option>)}
                  </select>
                </label>
                <label className="tutorial-status-filter">
                  <span>Status</span>
                  <select
                    value={tutorialFilter}
                    onChange={(event) => setTutorialFilter(event.target.value as TutorialFilter)}
                    aria-label="Filter tutorials by progress status"
                  >
                    <option value="all">All tutorials</option>
                    {session ? <option value="assigned">Assigned to work on</option> : null}
                    <option value="incomplete">All incomplete</option>
                    <option value="not-started">Not started</option>
                    <option value="learning">Learning</option>
                    <option value="ready">Ready for review</option>
                    <option value="complete">Completed</option>
                  </select>
                </label>
                <label className="search-field"><span>⌕</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search all tutorials" aria-label="Search all tutorials" /></label>
              </div>

              {query.trim() ? (
                <p className="global-search-note" id="tutorial-search-scope">Searching all learning paths. Clear the search to browse the selected skill category.</p>
              ) : null}

              <section className="skills-list">
                {visibleSkills.map((item) => {
                  const itemStatus = statuses[item.id] ?? "not-started";
                  const isEndorsed = sessionEndorsed.includes(item.id);
                  const selfReport = selfReportedSkills.find(
                    (report) => report.skillId === item.id,
                  );
                  const hasSelfReport = Boolean(selfReport);
                  const verifiedCredential = credentialRecords.find(
                    (record) => record.skillId === item.id,
                  );
                  const hasEndorsement = endorsementRecords.some(
                    (record) => record.skillId === item.id,
                  );
                  const badgeStateLabel = verifiedCredential
                    ? `Faculty verified ${verifiedCredential.level}`
                    : hasEndorsement
                      ? selfReport
                        ? `Endorsed ${selfReport.level}`
                        : "Endorsed"
                      : selfReport
                        ? `Self-reported ${selfReport.level}`
                        : "Badge pending";
                  const badgeStateClass =
                    verifiedCredential || hasEndorsement
                      ? "claim-verified"
                      : selfReport
                        ? `claim-${selfReport.level.toLowerCase()}`
                        : "claim-pending";
                  const canEndorse =
                    itemStatus === "ready" ||
                    itemStatus === "complete" ||
                    hasSelfReport;
                  const skillRequests = demonstrationRequests.filter(
                    (request) => request.skillId === item.id,
                  );
                  const currentMentorRequested = skillRequests.some(
                    (request) => request.mentorId === session?.profile.uid,
                  );
                  return (
                    <article className={`skill-row status-${itemStatus}`} key={item.id}>
                      <div className="status-marker"><span>{itemStatus === "complete" ? "✓" : itemStatus === "ready" ? "◎" : itemStatus === "learning" ? "◐" : ""}</span></div>
                      <div className="skill-copy">
                        <div className="skill-meta">
                          <span>{query.trim() && item.area !== activeArea.id ? `${learningAreas.find((area) => area.id === item.area)?.shortName ?? item.area} · ${item.group}` : item.group}</span>
                          {item.tier ? <em className={`tier tier-${item.tier.toLowerCase()}`}>Badge goal: {item.tier}</em> : null}
                          {isSelfTracking ? (
                            <details className="claim-picker">
                              <summary className={`claim-status ${badgeStateClass}`} aria-label={`Set your badge status for ${item.title}`}>
                                {badgeStateLabel} <span aria-hidden="true">⌄</span>
                              </summary>
                              <div className="badge-claim-buttons claim-picker-menu" aria-label={`Self-report ${item.title} badge level`}>
                                <button
                                  type="button"
                                  className={!selfReport ? "selected pending" : "pending"}
                                  disabled={!selfReport}
                                  onClick={(event) => {
                                    event.currentTarget.closest("details")?.removeAttribute("open");
                                    void clearSelfReportedBadge(item);
                                  }}
                                >
                                  Pending
                                </button>
                                <button
                                  type="button"
                                  className={selfReport?.level === "Silver" ? "selected silver" : "silver"}
                                  onClick={(event) => {
                                    event.currentTarget.closest("details")?.removeAttribute("open");
                                    void setSelfReportedBadge(item, "Silver");
                                  }}
                                  aria-pressed={selfReport?.level === "Silver"}
                                >
                                  Silver
                                </button>
                                <button
                                  type="button"
                                  className={selfReport?.level === "Gold" ? "selected gold" : "gold"}
                                  onClick={(event) => {
                                    event.currentTarget.closest("details")?.removeAttribute("open");
                                    void setSelfReportedBadge(item, "Gold");
                                  }}
                                  aria-pressed={selfReport?.level === "Gold"}
                                >
                                  Gold
                                </button>
                              </div>
                            </details>
                          ) : (
                            <em className={`claim-status ${badgeStateClass}`}>{badgeStateLabel}</em>
                          )}
                        </div>
                        <h3>{item.title}</h3>
                        <SkillResource item={item} />
                        {session && getKnowledgeBankForSkill(item.id, availableKnowledgeBanks) ? (
                          <button type="button" className="resource-link knowledge-check-link" onClick={() => {
                            setKnowledgeSkillId(item.id);
                            setActiveView("knowledge-checks");
                          }}>Knowledge check →</button>
                        ) : null}
                      </div>
                      <EndorsementStack count={endorsements[item.id] ?? 0} />
                      <div className="skill-action">
                        {isSelfTracking ? (
                          <div className="self-skill-actions">
                            {skillRequests.length ? (
                              <span className="demo-request-note">
                                Demo requested by {skillRequests.map((request) => request.mentorName).join(", ")}
                              </span>
                            ) : null}
                            <span className="skill-control-label">Tutorial progress</span>
                            <button className={`status-button status-${itemStatus}`} onClick={() => void advanceStatus(item)} title="Click to move to the next tutorial status">
                              <span>{statusLabels[itemStatus]}</span> <b>Change</b>
                            </button>
                          </div>
                        ) : role === "mentor" ? (
                          <div className="mentor-skill-actions">
                            <button className={isEndorsed ? "endorsed" : canEndorse ? "endorse-button" : "awaiting-button"} onClick={() => void endorse(item)} disabled={!canEndorse}>
                              {isEndorsed ? "Endorsed ✓" : canEndorse ? "Endorse skill" : "Not ready to endorse"}
                            </button>
                            <button className={currentMentorRequested ? "demo-requested-button" : "request-demo-button"} onClick={() => void toggleDemonstrationRequest(item)}>
                              {currentMentorRequested ? "Demo requested ✓" : "Request demo"}
                            </button>
                          </div>
                        ) : role === "director" ? (
                          <span className="director-review-label">Read only</span>
                        ) : (
                          <button className="sign-in-row-button" onClick={onRequireSignIn}>Sign in to track</button>
                        )}
                      </div>
                    </article>
                  );
                })}
                {!visibleSkills.length ? <div className="empty-state"><strong>No matching tutorials</strong><p>Try another search, category, or status filter.</p></div> : null}
              </section>
            </>
          ) : null}

          {view === "projects" ? (
            <>
              <section className="track-heading projects-heading">
                <div><span className="eyebrow">Applied learning</span><h1>Practice projects</h1><p>Use authentic briefs to move from following a tutorial to demonstrating a skill.</p><button className="brand-library-link" onClick={() => setActiveView("brand-guides")}>Open brand assets <span>→</span></button></div>
                <div className="project-count"><strong>{projectBriefs.length}</strong><span>complete<br />project briefs</span></div>
              </section>
              <section className="project-grid">
                {projectBriefs.map((item, index) => (
                  <article key={item.id} className={`project-card accent-${item.accent}`}>
                    <div className="project-art"><span>0{index + 1}</span><div className="project-art-pattern" /></div>
                    <div className="project-card-body">
                      <span className="eyebrow">{item.discipline}</span>
                      <h2>{item.title}</h2>
                      <p>{item.summary}</p>
                      <div className="project-card-facts"><span>{item.timeline}</span><span>{item.format}</span></div>
                      <button onClick={() => setProject(item)}>View project brief <span>→</span></button>
                    </div>
                  </article>
                ))}
              </section>
            </>
          ) : null}

          {view === "brand-guides" ? (
            <>
              <section className={`brand-guide-hero guide-${selectedBrandGuide}`}>
                <div>
                  <span className="eyebrow">{brandHero.eyebrow}</span>
                  <h1>{brandHero.title}</h1>
                  <p>{brandHero.copy}</p>
                </div>
                {brandHero.logo ? (
                  <img src={brandHero.logo} alt={brandHero.alt} />
                ) : (
                  <div className="athletics-reserve-mark"><span>Reserved</span><strong>3</strong><small>athletics files</small></div>
                )}
              </section>

              <section className="guide-selector" aria-label="Brand guide collections">
                {brandGuides.map((guide, index) => (
                  <button
                    type="button"
                    className={`${guide.enabled ? "available" : "coming-soon"} ${selectedBrandGuide === guide.id ? "selected" : ""}`}
                    key={guide.id}
                    disabled={!guide.enabled}
                    aria-pressed={selectedBrandGuide === guide.id}
                    onClick={() => guide.enabled && setSelectedBrandGuide(guide.id as BrandGuideId)}
                  >
                    <span>{String(index + 1).padStart(2, "0")}</span>
                    <div><strong>{guide.name}</strong><small>{guide.label}</small></div>
                    {selectedBrandGuide === guide.id ? <b>Viewing</b> : guide.enabled ? <b>Open →</b> : <b aria-label={`${guide.name} ${guide.label}`}>＋</b>}
                  </button>
                ))}
              </section>

              {selectedBrandGuide === "digital-corps" ? (
                <>
                  <section className="brand-foundations">
                    <div className="brand-foundations-heading">
                      <div><span className="eyebrow">Digital Corps</span><h2>Core brand foundations</h2><p>Keep the system recognizable, accessible, and consistent across print, social, motion, and environmental work.</p></div>
                      {dcGuide ? <a className="primary-button" href={dcGuide.href} download target={dcGuide.href.startsWith("https://") ? "_blank" : undefined} rel="noreferrer">Download complete guide <span>↓</span></a> : null}
                    </div>

                    <div className="foundation-grid">
                      <article className="logo-foundation">
                        <span className="foundation-number">01</span>
                        <div className="foundation-logo"><img src="/brand/digital-corps-symbol.png" alt="Digital Corps symbol" /></div>
                        <h3>Logo system</h3>
                        <p>Choose the primary, secondary, horizontal, or symbol version that fits the format. Preserve clear space and the original proportions.</p>
                        <ul><li>Never stretch, skew, or redraw the mark</li><li>Use an approved color variation</li><li>Keep small text out of favicon-scale uses</li></ul>
                      </article>

                      <article className="color-foundation">
                        <span className="foundation-number">02</span>
                        <h3>Color palette</h3>
                        <p>Lead with Digital Corps green and use the supporting colors deliberately.</p>
                        <div className="color-list">
                          <span style={{ "--swatch": "#054f45" } as React.CSSProperties}><i />DC Green <b>#054F45</b></span>
                          <span style={{ "--swatch": "#052420" } as React.CSSProperties}><i />Dark Green <b>#052420</b></span>
                          <span style={{ "--swatch": "#82a7a3" } as React.CSSProperties}><i />50% Green <b>#82A7A3</b></span>
                          <span style={{ "--swatch": "#bdbebf" } as React.CSSProperties}><i />Silver <b>#BDBEBF</b></span>
                          <span style={{ "--swatch": "#e7992b" } as React.CSSProperties}><i />Butterscotch <b>#E7992B</b></span>
                        </div>
                      </article>

                      <article className="type-foundation">
                        <span className="foundation-number">03</span>
                        <h3>Typography</h3>
                        <p className="type-sample">Abrade<br />ExtraBold</p>
                        <p>Use Abrade ExtraBold for bold display moments. Adobe Subline supports secondary and body copy in the full system.</p>
                      </article>

                      <article className="pattern-foundation">
                        <span className="foundation-number">04</span>
                        <div className="pattern-sample" />
                        <h3>Geometric pattern</h3>
                        <p>Use the supplied pattern as a supporting field, crop, or transition. Keep important copy readable and do not reconstruct the motif.</p>
                      </article>
                    </div>
                  </section>

                  <AssetLibrary title="Download Digital Corps assets" description="Use these original files rather than recreating brand elements." assets={digitalCorpsAssets} />
                </>
              ) : null}

              {selectedBrandGuide === "bsu-academics" ? (
                <>
                  <section className="brand-foundations bsu-foundations">
                    <div className="brand-foundations-heading">
                      <div><span className="eyebrow">BSU Academics</span><h2>Academic brand foundations</h2><p>This collection follows the 2020 Bemidji State University academic guide. Athletics files are intentionally excluded and reserved in their own section.</p></div>
                      {academicGuide ? <a className="primary-button" href={academicGuide.href} target="_blank" rel="noreferrer">Open complete guide <ExternalArrow /></a> : null}
                    </div>

                    <div className="foundation-grid">
                      <article className="logo-foundation bsu-logo-foundation">
                        <span className="foundation-number">01</span>
                        <div className="foundation-logo"><img src="/brand/bsu-academics/bemidji-state-logo.png" alt="Bemidji State University academic logo" /></div>
                        <h3>Academic logo</h3>
                        <p>The four approved uses are two-color, one-color, reversed, and textural reversed. Keep the mark legible and at least 1.5 inches wide in print.</p>
                        <ul><li>Never crop or use the visual mark alone</li><li>Never stretch, skew, recolor, or add effects</li><li>Reverse only over Evergreen</li></ul>
                      </article>

                      <article className="color-foundation">
                        <span className="foundation-number">02</span>
                        <h3>Evergreen & Snow</h3>
                        <p>Green and white are the primary school colors. Secondary nature colors may support them, but never replace or overpower them.</p>
                        <div className="color-list bsu-color-list">
                          <span style={{ "--swatch": "#004d43" } as React.CSSProperties}><i />Evergreen <b>#004D43</b></span>
                          <span style={{ "--swatch": "#ffffff" } as React.CSSProperties}><i />Snow <b>#FFFFFF</b></span>
                        </div>
                        <div className="secondary-palette" aria-label="BSU secondary palette">
                          <span>Water · PMS 660</span><span>Sky · PMS 7896</span><span>Fire · PMS 7578</span><span>Ice · PMS 428</span><span>Earth · PMS 7502</span><span>Night · PMS 5395</span>
                        </div>
                      </article>

                      <article className="type-foundation bsu-type-foundation">
                        <span className="foundation-number">03</span>
                        <h3>Typography</h3>
                        <p className="bsu-whitney-sample">Whitney</p>
                        <p className="bsu-garamond-sample">Adobe Garamond</p>
                        <p>Whitney is the primary family for editorial and signage needs. Adobe Garamond is the secondary family for refined supporting copy.</p>
                      </article>

                      <article className="pattern-foundation bsu-pattern-foundation">
                        <span className="foundation-number">04</span>
                        <div className="pattern-sample bsu-pattern-sample" />
                        <h3>Northwoods patterns</h3>
                        <p>Use bark, ice, rock, and pine textures as supporting fields. The pine pattern stays green or textured against a lighter sky; never reverse its values.</p>
                      </article>
                    </div>
                  </section>

                  <AssetLibrary title="Download BSU academic assets" description="Curated academic identity files, kept separate from the reserved athletics imagery." assets={bsuAcademicAssets} />
                </>
              ) : null}

              {selectedBrandGuide === "bsu-athletics" ? (
                <>
                  <section className="athletics-reserved-section">
                    <div className="athletics-reserved-heading">
                      <div><span className="eyebrow">BSU Athletics</span><h2>Athletics identity & reserved imagery</h2><p>The Beaver and Bucky files are now organized as athletics-only assets. The three sports photographs remain excluded from every BSU academic download.</p></div>
                      {athleticsLogos ? <a className="primary-button" href={athleticsLogos.href} download target={athleticsLogos.href.startsWith("https://") ? "_blank" : undefined} rel="noreferrer">Download athletics logos <span>↓</span></a> : null}
                    </div>
                    <div className="athletics-identity-summary">
                      <img src="/brand/bsu-athletics/bsu-beaver-icon.png" alt="BSU Beaver icon" />
                      <div><strong>Official identity files received</strong><p>Beaver icon and BSU lockups, baseball monogram, one-color and reversed options, plus eight editable Bucky mascot variations.</p></div>
                    </div>
                    <div className="athletics-preview-grid">
                      {athleticsAssets.map((asset, index) => (
                        <figure key={asset.src}><img src={asset.src} alt={asset.label} /><figcaption><span>{String(index + 1).padStart(2, "0")}</span>{asset.label}</figcaption></figure>
                      ))}
                    </div>
                    <div className="athletics-hold-note"><strong>Guide pending</strong><p>The official athletics identity assets are available, but a complete athletics brand guide has not yet been supplied. Keep these files isolated from the academic logo system until that guide is added.</p></div>
                  </section>
                  <AssetLibrary title="Download BSU Athletics assets" description="Athletics-only logo, mascot, and sports-photo packages—kept separate from BSU Academics." assets={bsuAthleticsDownloadAssets} />
                </>
              ) : null}

              {selectedBrandGuide === "tad" ? (
                <>
                  <section className="brand-foundations tad-foundations">
                    <div className="brand-foundations-heading">
                      <div><span className="eyebrow">Technology, Art & Design</span><h2>TAD brand foundations</h2><p>The 2024 system connects the school’s technology, art, design, and project disciplines through modular letterforms and a bright pillar palette.</p></div>
                      {tadGuide ? <a className="primary-button" href={tadGuide.href} target="_blank" rel="noreferrer">Open complete guide <ExternalArrow /></a> : null}
                    </div>

                    <div className="foundation-grid">
                      <article className="logo-foundation tad-logo-foundation">
                        <span className="foundation-number">01</span>
                        <div className="foundation-logo"><img src="/brand/tad/tad-horizontal-logo.png" alt="TAD School of Technology, Art and Design logo" /></div>
                        <h3>Modular logo system</h3>
                        <p>Use the black or white primary logo, the TAD icon alone, or the approved color secondary logo supplied in the package.</p>
                        <ul><li>Keep all three letter modules proportional</li><li>Choose the version that maintains contrast</li><li>Use the supplied vector rather than rebuilding it</li></ul>
                      </article>

                      <article className="color-foundation tad-color-foundation">
                        <span className="foundation-number">02</span>
                        <h3>Pillars of TAD</h3>
                        <p>Each pillar has a dedicated color. Use black text over these colors for WebAIM accessibility compliance; use white rarely.</p>
                        <div className="tad-palette-grid">
                          <span style={{ "--swatch": "#36b8b2" } as React.CSSProperties}><i />Design Teal<b>#36B8B2</b></span>
                          <span style={{ "--swatch": "#f15f52" } as React.CSSProperties}><i />Arts Red<b>#F15F52</b></span>
                          <span style={{ "--swatch": "#d9d94d" } as React.CSSProperties}><i />Project Yellow<b>#D9D94D</b></span>
                          <span style={{ "--swatch": "#57cf69" } as React.CSSProperties}><i />Engineering Green<b>#57CF69</b></span>
                          <span style={{ "--swatch": "#8761bf" } as React.CSSProperties}><i />Communication Purple<b>#8761BF</b></span>
                          <span style={{ "--swatch": "#f2a04e" } as React.CSSProperties}><i />Creativity Orange<b>#F2A04E</b></span>
                          <span style={{ "--swatch": "#6b86db" } as React.CSSProperties}><i />Computer Science Blue<b>#6B86DB</b></span>
                          <span style={{ "--swatch": "#f5f6f7" } as React.CSSProperties}><i />Gray<b>#F5F6F7</b></span>
                        </div>
                      </article>

                      <article className="type-foundation tad-type-foundation">
                        <span className="foundation-number">03</span>
                        <h3>Typography</h3>
                        <p className="tad-type-sample">Futura PT</p>
                        <div className="tad-type-weights"><span>Extra Bold</span><span>Bold</span><span>Light</span><span>Light Oblique</span></div>
                        <p>Use the Futura PT family consistently across TAD communications, matching weight and contrast to hierarchy.</p>
                      </article>

                      <article className="tad-practice-foundation">
                        <span className="foundation-number">04</span>
                        <div className="tad-practice-image"><img src="/brand/tad/bridgeman-preview.jpg" alt="Bridgeman Hall practice photograph" /></div>
                        <h3>Practice image</h3>
                        <p>The supplied layered Bridgeman Hall PSD is available for composites, color studies, and branded TAD project exercises.</p>
                      </article>
                    </div>
                  </section>

                  <AssetLibrary title="Download TAD assets" description="Official guide, logo artwork, modular alphabet sources, and the layered Bridgeman practice file." assets={tadAssets} />
                </>
              ) : null}
            </>
          ) : null}
        </div>

        <div className="mobile-nav" aria-label="Mobile navigation">
          <button data-tour="overview" className={view === "overview" ? "active" : ""} onClick={() => setActiveView("overview")}><span className="mobile-nav-icon" aria-hidden="true"><House /></span>Home</button>
          <button data-tour="start" className={view === "new-hire-onboarding" ? "active" : ""} onClick={() => setActiveView("new-hire-onboarding")}><span className="mobile-nav-icon" aria-hidden="true"><UserPlus /></span>Start</button>
          <button data-tour="learn" className={learningAreas.some((area) => area.id === view) ? "active" : ""} onClick={() => setActiveView(firstLearningPath)}><span className="mobile-nav-icon" aria-hidden="true"><GraduationCap /></span>Learn</button>
          <button data-tour="projects" className={view === "projects" ? "active" : ""} onClick={() => setActiveView("projects")}><span className="mobile-nav-icon" aria-hidden="true"><ClipboardCheck /></span>Projects</button>
          <button data-tour="brand" className={view === "brand-guides" ? "active" : ""} onClick={() => setActiveView("brand-guides")}><span className="mobile-nav-icon" aria-hidden="true"><BookOpen /></span>Brand</button>
          {session ? (
            <button data-tour="hours" className={view === "time-clock" ? "active" : ""} onClick={() => setActiveView("time-clock")}><span className="mobile-nav-icon" aria-hidden="true"><Clock3 /></span>Hours</button>
          ) : null}
          {session ? (
            <button data-tour="meet" className={view === "dc-meet" ? "active" : ""} onClick={() => setActiveView("dc-meet")}><span className="mobile-nav-icon" aria-hidden="true"><CalendarClock /></span>Meet</button>
          ) : null}
          {session ? (
            <button data-tour="assigned" className={view === "member-development" ? "active" : ""} onClick={() => setActiveView("member-development")}><span className="mobile-nav-icon" aria-hidden="true"><Medal /></span>Assigned</button>
          ) : null}
          {session ? (
            <button className={view === "knowledge-checks" ? "active" : ""} onClick={() => { if (setActiveView("knowledge-checks")) setKnowledgeSkillId(undefined); }}><span className="mobile-nav-icon" aria-hidden="true"><ClipboardCheck /></span>Checks</button>
          ) : null}
          {session ? (
            <button data-tour="team" className={view === "skills-dashboard" ? "active" : ""} onClick={() => setActiveView("skills-dashboard")}><span className="mobile-nav-icon" aria-hidden="true"><Users /></span>{role === "mentee" ? "Mentors" : "Team"}</button>
          ) : null}
          {role === "director" ? (
            <button className={view === "admin" ? "active" : ""} onClick={() => setActiveView("admin")}><span className="mobile-nav-icon" aria-hidden="true"><Settings /></span>Admin</button>
          ) : null}
          {role === "director" ? (
            <button className={view === "content-editor" ? "active" : ""} onClick={() => setActiveView("content-editor")}><span className="mobile-nav-icon" aria-hidden="true"><FilePenLine /></span>Edit content</button>
          ) : null}
        </div>
      </main>

      {undoAction ? (
        <aside className="undo-toast" role="status">
          <span>{undoAction.message}</span>
          <button type="button" onClick={() => void undoLastAction()} disabled={undoBusy}>
            {undoBusy ? "Restoring…" : "Undo"}
          </button>
          <button type="button" className="undo-dismiss" onClick={() => setUndoAction(null)} aria-label="Dismiss undo message">×</button>
        </aside>
      ) : null}
      <p className="sr-only" aria-live="polite">{announcement}</p>
      {project ? <ProjectModal project={project} onClose={() => setProject(null)} /> : null}
      {tourStep !== null ? <ProductTour steps={tourSteps} stepIndex={tourStep} onBack={() => moveTour(tourStep - 1)} onNext={() => moveTour(tourStep + 1)} onClose={() => setTourStep(null)} /> : null}
    </div>
  );
}
