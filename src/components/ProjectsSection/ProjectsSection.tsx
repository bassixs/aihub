import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowUpRight, MoreHorizontal, Pencil, Search, Trash2 } from 'lucide-react';
import { hasActiveDialog } from '../../hooks/useFocusTrap';
import { useAppStore } from '../../store/useAppStore';
import { Project } from '../../types/project';
import {
  MAC_EASE,
  MAC_SPRING_MENU,
  MAC_SPRING_MICRO,
  MAC_SPRING_PRESS,
  macTransition,
} from '../../utils/motion';
import { calcPopoverPosition, PopoverLayout } from '../../utils/popoverPosition';
import { registerSpatialElement } from '../../utils/spatialRegistry';
import { ConfirmDialog } from '../ConfirmDialog/ConfirmDialog';

type CardData = Pick<Project, 'id' | 'title' | 'initialPrompt' | 'coverUrl'>;

// Keep only presentation fields. A progress update replaces the project, but
// does not change the grid snapshot unless order or a visible field changes.
function createCardSelector() {
  let previous: CardData[] = [];
  let source: Project[] | undefined;
  return ({ projects }: { projects: Project[] }) => {
    if (source === projects) return previous;
    source = projects;
    const next = projects.map(({ id, title, initialPrompt, coverUrl }, index) => {
      const old = previous[index];
      return old?.id === id && old.title === title && old.initialPrompt === initialPrompt && old.coverUrl === coverUrl
        ? old : { id, title, initialPrompt, coverUrl };
    });
    if (next.length !== previous.length || next.some((card, i) => card !== previous[i])) previous = next;
    return previous;
  };
}

interface CardProps {
  project: CardData;
  index: number;
  isMenuOpen: boolean;
  renameDraft?: string;
  setRenameDraft: (value: string) => void;
  setRenamingId: (id: string | null) => void;
  toggleMenu: (project: CardData, trigger: HTMLButtonElement) => void;
}

const ProjectCard = React.memo(React.forwardRef<HTMLElement, CardProps>(function ProjectCard(
  { project, index, isMenuOpen, renameDraft, setRenameDraft, setRenamingId, toggleMenu }, ref
) {
  const isRenaming = renameDraft !== undefined;
  const isMorphedOut = useAppStore(s => s.hiddenCardProjectId === project.id);
  const reducedMotion = useAppStore(s => s.reducedMotion);
  const openProject = useAppStore(s => s.openProject);
  const renameProject = useAppStore(s => s.renameProject);
  const register = React.useCallback((el: HTMLElement | null) => {
    registerSpatialElement(`project-card-${project.id}`, el);
    if (typeof ref === 'function') ref(el);
    else if (ref) ref.current = el;
  }, [project.id, ref]);
  const commitRename = (id: string) => {
    if (renameDraft?.trim()) renameProject(id, renameDraft);
    setRenamingId(null);
  };

  return (
    <motion.article
      ref={register}
      layoutDependency={index}
      layout={!reducedMotion}
      className={`project-card ${isMorphedOut ? 'project-card--morphed-out' : ''}`}
      data-testid={`project-card-${project.id}`}
      initial={reducedMotion ? false : { opacity: 0, y: 10, scale: 0.96 }}
      animate={{
        opacity: isMorphedOut ? 0 : 1,
        y: 0,
        scale: isMorphedOut ? 0.96 : 1,
      }}
      exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.92 }}
      transition={macTransition(reducedMotion, {
        ...MAC_SPRING_MICRO,
        delay: reducedMotion || isMorphedOut ? 0 : Math.min(index, 6) * 0.03,
      })}
    >
      {project.coverUrl && (
        <img src={project.coverUrl} alt="" className="project-card-bg" />
      )}

      <div
        className="project-card-hit-area"
        role="button"
        tabIndex={0}
        aria-label={`Открыть проект ${project.title}`}
        onClick={() => {
          if (!isRenaming && !isMenuOpen) openProject(project.id);
        }}
        onKeyDown={e => {
          if ((e.key === 'Enter' || e.key === ' ') && !isRenaming) {
            e.preventDefault();
            openProject(project.id);
          }
        }}
      />

      <div className="project-card-top">
        <span />
        <span className="project-card-brand">Nova</span>
      </div>

      <div className="project-card-bottom">
        {isRenaming ? (
          <input
            type="text"
            className="project-card-rename-input"
            aria-label="Новое название проекта"
            data-testid="project-rename-input"
            value={renameDraft}
            autoFocus
            onChange={e => setRenameDraft(e.target.value)}
            onBlur={() => commitRename(project.id)}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commitRename(project.id);
              } else if (e.key === 'Escape') {
                e.stopPropagation();
                setRenamingId(null);
              }
            }}
          />
        ) : (
          <h3
            className="project-card-title"
            title={project.title}
            data-testid="project-card-title"
          >
            {project.title}
          </h3>
        )}

        <div className="project-card-actions">
          <motion.button
            type="button"
            className="project-open-btn"
            data-testid="project-open-btn"
            whileTap={reducedMotion ? undefined : { scale: 0.96 }}
            transition={macTransition(reducedMotion, MAC_SPRING_PRESS)}
            onClick={() => openProject(project.id)}
          >
            <ArrowUpRight size={14} />
            <span>Открыть</span>
          </motion.button>

          <motion.button
            type="button"
            className="project-menu-btn"
            aria-label={`Действия для проекта ${project.title}`}
            aria-haspopup="menu"
            aria-expanded={isMenuOpen}
            data-testid="project-menu-btn"
            whileTap={reducedMotion ? undefined : { scale: 0.92 }}
            transition={macTransition(reducedMotion, MAC_SPRING_PRESS)}
            onClick={e => toggleMenu(project, e.currentTarget)}
          >
            <MoreHorizontal size={16} />
          </motion.button>
        </div>
      </div>
    </motion.article>
  );
}));

export const ProjectsSection = React.memo(function ProjectsSection() {
  const selectCards = React.useMemo(createCardSelector, []);
  const projects = useAppStore(selectCards);
  const searchQuery = useAppStore(s => s.searchQuery);
  const reducedMotion = useAppStore(s => s.reducedMotion);
  const setSearchQuery = useAppStore(s => s.setSearchQuery);
  const deleteProject = useAppStore(s => s.deleteProject);

  const [menuState, setMenuState] = useState<{ project: CardData; layout: PopoverLayout; trigger: HTMLButtonElement } | null>(
    null
  );
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [pendingDelete, setPendingDelete] = useState<CardData | null>(null);
  const deleteMenuTriggerRef = useRef<HTMLButtonElement>(null);

  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (projects.length === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (hasActiveDialog()) return;
      const target = e.target as HTMLElement | null;
      const isInput = target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName);
      if (e.key === '/' && !isInput) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
      if (e.key === 'Escape') {
        if (menuState) setMenuState(null);
        else if (renamingId) setRenamingId(null);
      }
    };
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        !target?.closest('[data-project-menu-portal]') &&
        !target?.closest('[data-testid="project-menu-btn"]')
      ) {
        setMenuState(null);
      }
    };
    const onScrollOrResize = () => {
      if (menuState) setMenuState(null);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [projects.length, menuState, renamingId]);

  const toggleMenu = React.useCallback((project: CardData, triggerEl: HTMLButtonElement) => {
    if (menuState?.project.id === project.id) {
      setMenuState(null);
      return;
    }
    const rect = triggerEl.getBoundingClientRect();
    const layout = calcPopoverPosition({
      anchorRect: rect,
      preferredWidth: 184,
      estimatedHeight: 96,
      align: 'right',
      gap: 8,
    });
    setMenuState({ project, layout, trigger: triggerEl });
  }, [menuState]);

  if (projects.length === 0) {
    return null;
  }

  const q = searchQuery.trim().toLowerCase();
  const filtered = q
    ? projects.filter(
        p => p.title.toLowerCase().includes(q) || p.initialPrompt.toLowerCase().includes(q)
      )
    : projects;

  return (
    <motion.section
      className="projects-section"
      aria-label="Мои проекты"
      data-testid="projects-section"
      initial={reducedMotion ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={macTransition(reducedMotion, { duration: 0.28, ease: MAC_EASE })}
    >
      <div className="projects-header">
        <h2>Мои проекты</h2>
        <span className="projects-count" data-testid="projects-count">
          {projects.length}
        </span>
      </div>

      <div className="projects-search-bar">
        <Search size={16} />
        <input
          ref={searchInputRef}
          type="search"
          className="projects-search-input"
          placeholder="Фильмы, фото, музыка, герои"
          aria-label="Поиск по проектам"
          data-testid="projects-search-input"
          value={searchQuery}
          onChange={e => setSearchQuery(e.target.value)}
        />
        <span className="projects-search-kbd" aria-hidden="true">
          /
        </span>
      </div>

      {filtered.length === 0 ? (
        <p className="projects-empty-search" data-testid="projects-empty-search">
          По запросу «{searchQuery}» проекты не найдены.
        </p>
      ) : (
        <div className="projects-grid">
          <AnimatePresence mode="popLayout" initial={false}>
            {filtered.map((project, index) => (
              <ProjectCard
                key={project.id}
                project={project}
                index={index}
                isMenuOpen={menuState?.project.id === project.id}
                renameDraft={renamingId === project.id ? renameDraft : undefined}
                setRenameDraft={setRenameDraft}
                setRenamingId={setRenamingId}
                toggleMenu={toggleMenu}
              />
            ))}
          </AnimatePresence>
        </div>
      )}

      {createPortal(
        <AnimatePresence>
          {menuState && (
            <motion.div
              key={menuState.project.id}
              className="floating-menu floating-menu--portal"
              role="menu"
              data-project-menu-portal="true"
              data-testid="project-card-menu"
              style={{
                top: `${menuState.layout.top}px`,
                left: `${menuState.layout.left}px`,
                width: `${menuState.layout.width}px`,
                transformOrigin: menuState.layout.transformOrigin,
              }}
              initial={
                reducedMotion
                  ? { opacity: 0 }
                  : {
                      opacity: 0,
                      scale: 0.78,
                      y: menuState.layout.placement === 'bottom' ? -6 : 6,
                    }
              }
              animate={reducedMotion ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
              exit={
                reducedMotion
                  ? { opacity: 0 }
                  : {
                      opacity: 0,
                      scale: 0.8,
                      y: menuState.layout.placement === 'bottom' ? -5 : 5,
                    }
              }
              transition={macTransition(reducedMotion, MAC_SPRING_MENU)}
            >
              <button
                type="button"
                className="floating-menu-item"
                role="menuitem"
                data-testid="project-rename-action"
                onClick={() => {
                  const target = menuState.project;
                  setMenuState(null);
                  setRenameDraft(target.title);
                  setRenamingId(target.id);
                }}
              >
                <Pencil size={14} />
                <span>Переименовать</span>
              </button>
              <button
                type="button"
                className="floating-menu-item floating-menu-item--danger"
                role="menuitem"
                data-testid="project-delete-action"
                onClick={() => {
                  const target = menuState.project;
                  deleteMenuTriggerRef.current = menuState.trigger;
                  setMenuState(null);
                  setPendingDelete(target);
                }}
              >
                <Trash2 size={14} />
                <span>Удалить</span>
              </button>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body
      )}

      <ConfirmDialog
        open={pendingDelete !== null}
        title="Удалить проект?"
        description={
          pendingDelete
            ? `Проект «${pendingDelete.title}», переписка и локальные вложения будут удалены без возможности восстановления.`
            : ''
        }
        confirmLabel="Удалить"
        cancelLabel="Отмена"
        returnFocus={() => useAppStore.getState().projects.some(project => project.id === pendingDelete?.id)
          ? deleteMenuTriggerRef.current
          : document.querySelector<HTMLElement>('[data-testid="home-prompt-input"]')}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (pendingDelete) {
            deleteProject(pendingDelete.id);
          }
          setPendingDelete(null);
        }}
      />
    </motion.section>
  );
});
