/// Registers the Host half of dsh-presentation-coach.
///
/// The panel is rendered in the browser; the Host owns the definitions, the
/// PowerPoint rendering routes, and the credentialed speech bridge. Plain ESM so
/// the Loader can import it without a build step.
import workspace from './workspace-assets/host.cjs'
import { applyDefinitions } from './host/definitions.mjs'
import { applyHost } from './host/render.mjs'
import { applyLive } from './host/live.mjs'

export const inject = ['webServer', 'credentials', 'agents', 'tools', 'agentDefaultModel']

export function apply(ctx) {
  workspace.apply(ctx)
  ctx.effect(() => applyDefinitions(ctx), 'dsh-presentation-coach: definitions')
  ctx.effect(() => applyHost(ctx), 'dsh-presentation-coach: powerpoint routes')
  ctx.effect(() => applyLive(ctx), 'dsh-presentation-coach: live speech routes')
}
