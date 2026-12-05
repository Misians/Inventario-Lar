import { useMemo, useState } from 'react'
import { Bell, Check, CheckCheck, Package, Printer, UserRoundCheck } from 'lucide-react'
import type { AppNotification, NotificationType, Tab } from '../types'
import { getLabInfo } from '../lib/labs'
import { Empty } from '../components/ui'

type FilterKey = 'all' | 'unread' | NotificationType

export function NotificationsPage({
  notifications,
  currentUid,
  onMarkRead,
  onMarkAllRead,
  onNavigate,
}: {
  notifications: AppNotification[]
  currentUid: string
  onMarkRead: (notification: AppNotification) => void
  onMarkAllRead: () => void
  onNavigate: (tab: Tab) => void
}) {
  const [filter, setFilter] = useState<FilterKey>('all')

  const unreadCount = useMemo(
    () => notifications.filter((item) => !item.read_by?.includes(currentUid)).length,
    [notifications, currentUid],
  )

  const filtered = useMemo(() => {
    return notifications.filter((item) => {
      if (filter === 'unread') return !item.read_by?.includes(currentUid)
      if (filter === 'all') return true
      return item.type === filter
    })
  }, [notifications, filter, currentUid])

  const formatDateTime = (iso: string) => {
    try {
      return new Intl.DateTimeFormat('pt-BR', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(iso))
    } catch {
      return iso
    }
  }

  const getMeta = (type: NotificationType) => {
    switch (type) {
      case 'loan_created':
        return { icon: <Package size={17} />, tone: 'blue', label: 'Retirada', actionLabel: 'Abrir Histórico' }
      case 'printer_reservation':
        return { icon: <Printer size={17} />, tone: 'amber', label: 'Impressora 3D', actionLabel: 'Abrir Impressora 3D' }
      case 'access_request':
        return { icon: <UserRoundCheck size={17} />, tone: 'green', label: 'Cadastro', actionLabel: 'Aprovar acessos' }
    }
  }

  return (
    <div className="notifications-page">
      <div className="notifications-toolbar">
        <div className="filter-pills">
          <button type="button" className={`filter-pill ${filter === 'all' ? 'active' : ''}`} onClick={() => setFilter('all')}>
            Todas ({notifications.length})
          </button>
          <button type="button" className={`filter-pill ${filter === 'unread' ? 'active' : ''}`} onClick={() => setFilter('unread')}>
            Não lidas ({unreadCount})
          </button>
          <button type="button" className={`filter-pill ${filter === 'loan_created' ? 'active' : ''}`} onClick={() => setFilter('loan_created')}>
            Retiradas
          </button>
          <button type="button" className={`filter-pill ${filter === 'printer_reservation' ? 'active' : ''}`} onClick={() => setFilter('printer_reservation')}>
            Impressora 3D
          </button>
          <button type="button" className={`filter-pill ${filter === 'access_request' ? 'active' : ''}`} onClick={() => setFilter('access_request')}>
            Cadastros
          </button>
        </div>

        {unreadCount > 0 && (
          <button type="button" className="secondary-button compact-btn" onClick={onMarkAllRead}>
            <CheckCheck size={15} /> Marcar todas como lidas
          </button>
        )}
      </div>

      {filtered.length === 0 ? (
        <Empty text={filter === 'unread' ? 'Nenhuma notificação não lida.' : 'Nenhuma notificação registrada até o momento.'} />
      ) : (
        <div className="notifications-list">
          {filtered.map((item) => {
            const isUnread = !item.read_by?.includes(currentUid)
            const meta = getMeta(item.type)
            const lab = getLabInfo(item.lab_id)

            return (
              <article key={item.id} className={`notification-card ${isUnread ? 'unread' : ''}`}>
                <span className={`stat-icon ${meta.tone}`}>{meta.icon}</span>

                <div className="notification-body">
                  <div className="notification-top-row">
                    <div className="notification-badges">
                      <span className="lab-badge" data-lab={lab.id}>{lab.code}</span>
                      <span className="notification-type-tag">{meta.label}</span>
                      {isUnread && <span className="notification-unread-dot" title="Não lida" />}
                    </div>
                    <time className="notification-time">{formatDateTime(item.created_at)}</time>
                  </div>

                  <h4>{item.title}</h4>
                  <p>{item.message}</p>
                </div>

                <div className="notification-actions">
                  <button
                    type="button"
                    className="secondary-button compact-btn"
                    onClick={() => {
                      if (isUnread) onMarkRead(item)
                      onNavigate(item.target_tab)
                    }}
                  >
                    {meta.actionLabel}
                  </button>
                  {isUnread && (
                    <button
                      type="button"
                      className="icon-toggle-btn"
                      title="Marcar como lida"
                      aria-label="Marcar como lida"
                      onClick={() => onMarkRead(item)}
                    >
                      <Check size={15} />
                    </button>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      )}

      <div className="notifications-hint">
        <Bell size={14} />
        <span>Notificações são geradas automaticamente em retiradas de equipamentos, solicitações da impressora 3D e novos cadastros.</span>
      </div>
    </div>
  )
}
