/// Registers the Host half of dsh-presentation-coach.
///
/// The panel is rendered in the browser; the Host owns the definitions, the
/// PowerPoint rendering routes, saved-report routes, and the feedback inbox.
/// Plain ESM so the Loader can import it without a build step.
import { createRequire } from 'node:module'
import workspace from './workspace-assets/host.cjs'
import { applyDefinitions } from './host/definitions.mjs'
import { applyHost } from './host/render.mjs'
import { applyReports } from './host/reports.mjs'
import { applyFeedback } from './host/feedback.mjs'
import { log, createLogger } from './host/log.mjs'

const { version } = createRequire(import.meta.url)('./package.json')
export const inject = ['webServer', 'credentials', 'agents', 'tools', 'agentDefaultModel', 'sessionProjections']

export function apply(ctx) {
  log.info('plugin', 'started', { version, pid: process.pid })
  const metrics = createLogger({performance:true, level:'info', retentionDays:90})
  const { bridge } = workspace.apply(ctx, log.child({pluginVersion:version}), metrics.child({pluginVersion:version}))
  ctx.inject?.(['sessionProjections'], scope => { bridge.projections = scope.sessionProjections })
  ctx.inject?.(['llm','attachments'], scope => {
    scope.effect(() => {
      bridge.vision = scope
      return () => { if (bridge.vision === scope) bridge.vision = undefined }
    }, 'dsh-presentation-coach: selection images')
  })
  ctx.inject?.(['fs','workingDirectory'], scope => {
    scope.effect(() => {
      bridge.workspace = scope
      return () => { if (bridge.workspace === scope) bridge.workspace = undefined }
    }, 'dsh-presentation-coach: course files')
  })
  ctx.effect(() => applyDefinitions(ctx, log), 'dsh-presentation-coach: definitions')
  ctx.effect(() => applyHost(ctx, log), 'dsh-presentation-coach: powerpoint routes')
  ctx.effect(() => applyReports(ctx, log), 'dsh-presentation-coach: saved report routes')
  ctx.effect(() => applyFeedback(ctx, agent => {
    const sessionId = workspace.sessionOf(agent)
    return sessionId && bridge.allowsFeedback(sessionId) ? sessionId : undefined
  }, log, (session,traceId)=>bridge.feedbackContext(session,traceId)), 'dsh-presentation-coach: feedback')
  ctx.effect(() => () => {
    log.info('plugin', 'stopped', { pid: process.pid })
    void metrics.close()
    void log.flush()
  }, 'dsh-presentation-coach: log flush')
}
