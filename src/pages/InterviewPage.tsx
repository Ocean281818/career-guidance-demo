import { FormEvent, useState } from 'react'
import { interviewQuestions } from '../data/mock'
import { Icon } from '../components/Icon'

type Message = { from: 'ai' | 'me'; text: string }

export function InterviewPage() {
  const [messages, setMessages] = useState<Message[]>([{ from: 'ai', text: interviewQuestions[0] }])
  const [input, setInput] = useState('')
  const [finished, setFinished] = useState(false)
  const send = (e: FormEvent) => {
    e.preventDefault()
    if (!input.trim()) return
    const answer = input.trim()
    const next = messages.filter(m => m.from === 'ai').length
    setMessages([...messages, { from: 'me', text: answer }, { from: 'ai', text: interviewQuestions[Math.min(next, interviewQuestions.length - 1)] }])
    setInput('')
    if (messages.length >= 5) setFinished(true)
  }
  return <div className="page interview-page"><header className="page-header"><div><span className="eyebrow">TEXT INTERVIEW · TECHNICAL ROUND</span><h1>模拟面试</h1><p className="muted">计算机视觉算法实习生 · 星海智能</p></div><div className="interview-timer"><span className="live-dot" /> 04:32</div></header><div className="interview-layout"><section className="panel chat-panel"><div className="chat-top"><div className="ai-avatar"><Icon name="spark" /></div><div><strong>职迹 AI 面试官</strong><span>根据你的简历动态追问</span></div><span className="round-pill">技术一面</span></div><div className="chat-messages">{messages.map((message, index) => <div key={index} className={'message-row ' + message.from}><div className="message-bubble">{message.text}</div></div>)}{finished && <div className="message-row ai"><div className="message-bubble success-bubble">本轮回答已记录。你可以继续完成面试，结束后查看完整反馈。</div></div>}</div><form className="chat-composer" onSubmit={send}><input value={input} onChange={e => setInput(e.target.value)} placeholder="输入你的回答…" /><button className="send-button" type="submit"><Icon name="arrow" /></button></form></section><aside className="panel interview-side"><span className="eyebrow">INTERVIEW GUIDE</span><h3>这场面试会关注</h3><div className="focus-list"><span><Icon name="check" />项目真实性</span><span><Icon name="check" />技术深度</span><span><Icon name="check" />问题解决能力</span><span><Icon name="check" />表达与沟通</span></div><div className="side-divider" /><span className="eyebrow">SESSION</span><div className="session-stat"><strong>{messages.filter(m => m.from === 'ai').length}</strong><span>已回答问题</span></div><button className="outline-button full" onClick={() => setFinished(true)}>结束并查看报告</button></aside></div></div>
}
