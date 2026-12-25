import React from 'react';
import type { PluginDataEnvelope, PluginManifest } from '@shared/types';
import { ActionButton, StatTile, WidgetShell } from './ui';

export interface PluginWidgetProps<T = unknown> {
  manifest: PluginManifest;
  config: Record<string, unknown>;
  envelope: PluginDataEnvelope<T> | null;
  isLoading: boolean;
  isEditing: boolean;
  onRefresh: () => void;
  onAction: (action: string, payload?: Record<string, unknown>) => Promise<{ ok: boolean; message?: string }>;
  onOpenSettings: () => void;
}

export type PluginWidgetComponent<T = unknown> = React.FC<PluginWidgetProps<T>>;

const componentRegistry = new Map<string, PluginWidgetComponent<any>>();

export function registerPluginWidget<T = unknown>(
  pluginId: string,
  component: PluginWidgetComponent<T>
): void {
  componentRegistry.set(pluginId, component);
}

export function getPluginWidget(pluginId: string): PluginWidgetComponent<any> {
  return componentRegistry.get(pluginId) ?? GenericDeclarativeWidget;
}

/**
 * Adaptive Fallback Declarative Renderer for external drop-in plugins
 * Automatically morphs between micro / compact / wide / expanded forms!
 */
export const GenericDeclarativeWidget: PluginWidgetComponent = ({
  manifest,
  envelope,
  isLoading,
  isEditing,
  onRefresh,
  onAction,
  onOpenSettings,
}) => {
  const decl = envelope?.declarative;
  return (
    <WidgetShell
      manifest={manifest}
      mode={envelope?.mode ?? 'live'}
      statusText={envelope?.statusText}
      isLoading={isLoading}
      isEditing={isEditing}
      onRefresh={onRefresh}
      onOpenSettings={onOpenSettings}
      footerActions={
        decl?.actions && decl.actions.length > 0 ? (
          <div className="flex items-center gap-1.5 flex-wrap">
            {decl.actions.map((act) => (
              <ActionButton
                key={act.id}
                variant={act.variant ?? 'secondary'}
                onClick={() => void onAction(act.id)}
              >
                {act.label}
              </ActionButton>
            ))}
          </div>
        ) : undefined
      }
    >
      {({ form }) => {
        if (form === 'micro') {
          const primary = decl?.metrics?.[0];
          const firstAct = decl?.actions?.[0];
          return (
            <div className="h-full flex flex-col justify-between gap-2">
              {primary ? (
                <div>
                  <div className="text-2xl font-semibold tabular-nums tracking-tight" style={{ color: primary.color }}>
                    {primary.value}
                  </div>
                  <div className="text-[11px] truncate" style={{ color: 'var(--text-secondary)' }}>
                    {primary.label}
                  </div>
                </div>
              ) : (
                <p className="text-xs line-clamp-2" style={{ color: 'var(--text-secondary)' }}>
                  {decl?.summary || manifest.description}
                </p>
              )}
              {firstAct && (
                <ActionButton variant="primary" onClick={() => void onAction(firstAct.id)} className="w-full">
                  {firstAct.label}
                </ActionButton>
              )}
            </div>
          );
        }

        if (form === 'wide') {
          return (
            <div className="h-full grid grid-cols-12 gap-3 items-center">
              <div className="col-span-5 space-y-2">
                {decl?.summary && (
                  <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    {decl.summary}
                  </p>
                )}
                {decl?.actions && decl.actions.length > 0 && (
                  <div className="flex items-center gap-1.5 flex-wrap pt-1">
                    {decl.actions.map((act) => (
                      <ActionButton
                        key={act.id}
                        variant={act.variant ?? 'secondary'}
                        onClick={() => void onAction(act.id)}
                      >
                        {act.label}
                      </ActionButton>
                    ))}
                  </div>
                )}
              </div>
              <div className="col-span-7 grid grid-cols-2 gap-2">
                {(decl?.metrics ?? []).map((m, idx) => (
                  <StatTile key={idx} label={m.label} value={m.value} sub={m.delta} accent={m.color} />
                ))}
              </div>
            </div>
          );
        }

        return (
          <div className="space-y-2.5">
            {decl?.summary && (
              <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                {decl.summary}
              </p>
            )}
            {decl?.metrics && decl.metrics.length > 0 && (
              <div className="grid grid-cols-2 gap-2">
                {decl.metrics.map((m, idx) => (
                  <StatTile key={idx} label={m.label} value={m.value} sub={m.delta} accent={m.color} />
                ))}
              </div>
            )}
            {decl?.items && decl.items.length > 0 && (
              <div className="space-y-1.5">
                {decl.items.map((it, idx) => (
                  <div key={idx} className="rounded-xl px-3 py-2 glass-subtle flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-medium truncate">{it.title}</div>
                      {it.subtitle && (
                        <div className="text-[11px] truncate" style={{ color: 'var(--text-tertiary)' }}>
                          {it.subtitle}
                        </div>
                      )}
                    </div>
                    {it.badge && (
                      <span className="text-[10px] px-2 py-0.5 rounded-full glass-subtle shrink-0">{it.badge}</span>
                    )}
                  </div>
                ))}
              </div>
            )}
            {!decl && (
              <pre className="text-[11px] rounded-xl p-2.5 glass-subtle overflow-auto">
                {JSON.stringify(envelope?.data ?? {}, null, 2)}
              </pre>
            )}
          </div>
        );
      }}
    </WidgetShell>
  );
};
