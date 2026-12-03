import React, { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, MoreHorizontal, Pencil, Search, Trash2 } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';

export const ProjectsSection: React.FC = () => {
  const projects = useAppStore(s => s.projects);
  const searchQuery = useAppStore(s => s.searchQuery);
  const setSearchQuery = useAppStore(s => s.setSearchQuery);
  const openProject = useAppStore(s => s.openProject);
  const renameProject = useAppStore(s => s.renameProject);
  const deleteProject = useAppStore(s => s.deleteProject);

  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (projects.length === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput = target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName);
      if (e.key === '/' && !isInput) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
      if (e.key === 'Escape') {
        setMenuOpenId(null);
        setRenamingId(null);
      }
    };
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest('.project-card-actions, .floating-menu')) {
        setMenuOpenId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [projects.length]);

  // Строгое требование: пока нет ни одного проекта, блок полностью отсутствует в DOM.
  if (projects.length === 0) {
    return null;
  }

  const q = searchQuery.trim().toLowerCase();
  const filtered = q
    ? projects.filter(
        p => p.title.toLowerCase().includes(q) || p.initialPrompt.toLowerCase().includes(q)
      )
    : projects;

  const commitRename = (id: string) => {
    if (renameDraft.trim()) {
      renameProject(id, renameDraft);
    }
    setRenamingId(null);
  };

  return (
    <section className="projects-section" aria-label="Мои проекты" data-testid="projects-section">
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
          {filtered.map(project => {
            const isRenaming = renamingId === project.id;
            const isMenuOpen = menuOpenId === project.id;

            return (
              <article
                key={project.id}
                className="project-card"
                data-testid={`project-card-${project.id}`}
                onClick={() => {
                  if (!isRenaming && !isMenuOpen) openProject(project.id);
                }}
              >
                {project.coverUrl && (
                  <img src={project.coverUrl} alt="" className="project-card-bg" />
                )}

                <div className="project-card-top">
                  <span />
                  <span className="project-card-brand">AIHub</span>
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
                      onClick={e => e.stopPropagation()}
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
                    <h3 className="project-card-title" data-testid="project-card-title">
                      {project.title}
                    </h3>
                  )}

                  <div className="project-card-actions" onClick={e => e.stopPropagation()}>
                    <button
                      type="button"
                      className="project-open-btn"
                      data-testid="project-open-btn"
                      onClick={() => openProject(project.id)}
                    >
                      <ArrowUpRight size={14} />
                      <span>Открыть</span>
                    </button>

                    <button
                      type="button"
                      className="project-menu-btn"
                      aria-label="Действия с проектом"
                      data-testid="project-menu-btn"
                      onClick={() => setMenuOpenId(prev => (prev === project.id ? null : project.id))}
                    >
                      <MoreHorizontal size={16} />
                    </button>
                  </div>
                </div>

                {isMenuOpen && (
                  <div
                    className="floating-menu"
                    role="menu"
                    data-testid="project-card-menu"
                    onClick={e => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      className="floating-menu-item"
                      role="menuitem"
                      data-testid="project-rename-action"
                      onClick={() => {
                        setMenuOpenId(null);
                        setRenameDraft(project.title);
                        setRenamingId(project.id);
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
                        setMenuOpenId(null);
                        deleteProject(project.id);
                      }}
                    >
                      <Trash2 size={14} />
                      <span>Удалить</span>
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};
