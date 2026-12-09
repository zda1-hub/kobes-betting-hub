const config = window.__KBH_MEMBERSHIP_CONFIG__;
const query = (selector) => document.querySelector(selector);
const fragment = new URLSearchParams(location.hash.slice(1));
let displayedRequestId = '';
let token = fragment.get('session') || localStorage.getItem('kbh.admin.session') || sessionStorage.getItem('kbh.admin.session') || '';
if (fragment.get('session')) history.replaceState(null, '', location.pathname);
if (token) localStorage.setItem('kbh.admin.session', token);
query('[data-login]').href = config.workerOrigin + '/admin/login';

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[character]);

function dateValue(value) {
  if (value === null || value === undefined || value === '') return null;
  const date = new Date(typeof value === 'number' && value < 1e12 ? value * 1000 : value);
  return Number.isFinite(date.getTime()) ? date : null;
}

function azTime(value) {
  const date = dateValue(value);
  if (!date) return 'Time unavailable';
  return new Intl.DateTimeFormat('en-US', { timeZone: 'America/Phoenix', month: 'short', day: 'numeric',
    hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(date);
}

function pacificToday() {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles',
    year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const date = Object.fromEntries(parts.filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
  return `${date.year}-${date.month}-${date.day}`;
}

function latest(source) { return source?.status === 'available' ? source.rows?.[0] || null : null; }
function stateFor(value) {
  const state = String(value || '').toLowerCase();
  if (['published', 'posted', 'sent', 'completed'].includes(state)) return ['ok', 'Published'];
  if (['failed', 'held', 'expired', 'needs_attention', 'error'].includes(state)) return ['error', state.replaceAll('_', ' ')];
  if (['approved', 'pending', 'queued', 'publishing', 'scheduled', 'creating_container'].includes(state)) return ['warn', state.replaceAll('_', ' ')];
  return ['unknown', state ? state.replaceAll('_', ' ') : 'No receipt'];
}
function recent(value, minutes = 10) {
  const when = dateValue(value);
  return Boolean(when && Date.now() - when.getTime() >= 0 && Date.now() - when.getTime() < minutes * 60_000);
}
function workState(value, when) {
  const state = String(value || '').toLowerCase();
  if (['working', 'publishing', 'creating_container', 'processing', 'rendering'].includes(state) && recent(when, 15)) return 'working';
  if (['published', 'posted', 'sent', 'completed', 'approved'].includes(state) && recent(when, 5)) return 'recent';
  return 'idle';
}

// Kobe's proposed company structure. Only mapped receipt stations are described as connected.
const departments = [
  ['Executive AI Management', 'Strategy, delegation, quality control and daily briefings', ['CMO']],
  ['Social Media', 'Instagram, X, TikTok, YouTube and cross-platform reporting', ['CMO', 'Relay', 'Loop']],
  ['Production', 'Graphics, video, writing, formatting and review', ['Scribe', 'Frame', 'Proof']],
  ['Daily Distribution', 'Play intake, research, write-ups, delivery and results', ['Scout']],
  ['Advertising', 'Creative, campaigns, budget monitoring and conversion reporting', []],
  ['Discord Community', 'Onboarding, support, moderation and server health', []],
  ['Sales & Membership', 'Subscriptions, referrals, retention and revenue reports', []],
  ['Sports Intelligence', 'Player, team, injury, market and source research', []],
  ['Technology', 'Website, integrations, bots, databases and security', []],
  ['Finance', 'Revenue, expenses, forecasting and reporting', []],
  ['Customer Experience', 'Feedback, reputation, satisfaction and retention', []],
  ['Business Development', 'Partnerships, expansion and product ideas', []],
  ['Compliance & Risk', 'Advertising policy, record integrity, privacy and member safety', []],
  ['Competitor Intelligence', 'Public competitor monitoring, analysis and strategy', []],
];

// Proposed roles transcribed from Kobe’s organization outline; these are not live agents.
const proposedRoles = {
  "Executive AI Management": [
    {
      "name": "COO Agent",
      "roles": []
    },
    {
      "name": "CMO Agent",
      "roles": []
    },
    {
      "name": "CTO Agent",
      "roles": []
    },
    {
      "name": "CFO Agent",
      "roles": []
    },
    {
      "name": "Director of Performance",
      "roles": []
    },
    {
      "name": "Task Delegation Agent",
      "roles": []
    },
    {
      "name": "Quality Control Agent",
      "roles": []
    },
    {
      "name": "Daily Briefing Agent",
      "roles": []
    },
    {
      "name": "Business Strategy Agent",
      "roles": []
    }
  ],
  "Social Media": [
    {
      "name": "Instagram Management",
      "roles": [
        "Instagram Director",
        "Feed Post Agent",
        "Story Agent",
        "Reel Agent",
        "Caption Agent",
        "Engagement Agent",
        "DM Agent",
        "Analytics Agent"
      ]
    },
    {
      "name": "X/Twitter Management",
      "roles": [
        "X Director",
        "Daily Picks Agent",
        "Winning Picks Agent",
        "Live Updates Agent",
        "Reply Agent",
        "Trend Agent",
        "Analytics Agent"
      ]
    },
    {
      "name": "TikTok Management",
      "roles": [
        "TikTok Director",
        "Video Script Agent",
        "Short-Form Video Agent",
        "Trending Audio Agent",
        "Caption Agent",
        "Analytics Agent"
      ]
    },
    {
      "name": "YouTube Management",
      "roles": [
        "YouTube Director",
        "Shorts Agent",
        "Long-Form Video Agent",
        "Thumbnail Agent",
        "SEO Agent",
        "Analytics Agent"
      ]
    },
    {
      "name": "Cross-Platform Management",
      "roles": [
        "Content Calendar Agent",
        "Brand Voice Agent",
        "Trend Research Agent",
        "Content Repurposing Agent",
        "Social Reporting Agent"
      ]
    }
  ],
  "Production": [
    {
      "name": "Graphic Design",
      "roles": [
        "Graphic Director",
        "Betting Slip Designer",
        "Promotional Graphic Designer",
        "Results Graphic Designer",
        "Story Designer"
      ]
    },
    {
      "name": "Video Production",
      "roles": [
        "Video Director",
        "Video Editor",
        "Reel Editor",
        "TikTok Editor",
        "Shorts Editor"
      ]
    },
    {
      "name": "Written Content",
      "roles": [
        "Copywriting Director",
        "Play Write-Up Agent",
        "Promotional Copy Agent",
        "Caption Writer",
        "Newsletter Writer"
      ]
    },
    {
      "name": "Brand Management",
      "roles": [
        "Brand Consistency Agent",
        "Asset Manager",
        "Design Quality Agent"
      ]
    },
    {
      "name": "Product Formatting",
      "roles": [
        "Betting Slip Formatter",
        "Parlay Formatter",
        "Statistical Table Formatter",
        "Discord Embed Designer"
      ]
    },
    {
      "name": "Quality Assurance",
      "roles": [
        "Spelling Checker",
        "Statistical Accuracy Checker",
        "Formatting Reviewer",
        "Final Approval Agent"
      ]
    }
  ],
  "Daily Distribution": [
    {
      "name": "Play Intake",
      "roles": [
        "Play Submission Agent",
        "Play Identification Agent",
        "Player/Game Identification Agent",
        "Odds Recording Agent",
        "Source Tracking Agent",
        "Duplicate Detection Agent"
      ]
    },
    {
      "name": "Statistical Research",
      "roles": [
        "Player Statistics Agent",
        "Team Statistics Agent",
        "Opponent Research Agent",
        "Hit Rate Agent",
        "Alternate Line Agent",
        "Historical Performance Agent",
        "Injury Verification Agent",
        "Data Verification Agent"
      ]
    },
    {
      "name": "Play Write-Ups",
      "roles": [
        "Player Prop Agent",
        "Same-Team Combo Agent",
        "Parlay Write-Up Agent",
        "High Alternate Hit Rate Agent",
        "Game Analysis Agent",
        "Statistical Summary Agent",
        "Disclaimer and Formatting Agent"
      ]
    },
    {
      "name": "Daily Distribution",
      "roles": [
        "Morning Product Assembly Agent",
        "VIP Channel Distribution Agent",
        "Free Channel Distribution Agent",
        "Instagram Distribution Agent",
        "X Distribution Agent",
        "Scheduled Posting Agent",
        "Delivery Verification Agent"
      ]
    },
    {
      "name": "Results",
      "roles": [
        "Final Score Agent",
        "Winning Play Agent",
        "Losing Play Agent",
        "Push Identification Agent",
        "Results Graphic Agent",
        "Daily Record Agent",
        "Historical Database Agent"
      ]
    }
  ],
  "Advertising": [
    {
      "name": "Advertising Strategy",
      "roles": [
        "Campaign Strategist",
        "Competitor Ad Research Agent",
        "Market Research Agent"
      ]
    },
    {
      "name": "Creative Advertising",
      "roles": [
        "Ad Graphic Designer",
        "Video Ad Producer",
        "Ad Copywriter",
        "Creative Testing Agent"
      ]
    },
    {
      "name": "Campaign Management",
      "roles": [
        "Meta Campaign Agent",
        "TikTok Campaign Agent",
        "X Campaign Agent",
        "Budget Monitoring Agent"
      ]
    },
    {
      "name": "Audience Research",
      "roles": [
        "Target Audience Agent",
        "Customer Persona Agent",
        "Market Research Agent"
      ]
    },
    {
      "name": "Conversion Optimization",
      "roles": [
        "Landing Page Agent",
        "Website Copy Agent",
        "Checkout Optimization Agent"
      ]
    },
    {
      "name": "Analytics",
      "roles": [
        "Cost Per Acquisition Agent",
        "Conversion Tracking Agent",
        "Campaign Reporting Agent"
      ]
    }
  ],
  "Discord Community": [
    {
      "name": "Member Onboarding",
      "roles": [
        "Welcome Agent",
        "Verification Agent",
        "New Member Guide Agent",
        "Role Assignment Agent"
      ]
    },
    {
      "name": "Customer Support",
      "roles": [
        "Support Director",
        "General Questions Agent",
        "Payment Support Agent",
        "VIP Access Agent"
      ]
    },
    {
      "name": "Automated Replies",
      "roles": [
        "FAQ Agent",
        "Command Response Agent",
        "Product Information Agent",
        "DM Response Agent"
      ]
    },
    {
      "name": "Moderation",
      "roles": [
        "Moderation Director",
        "Spam Detection Agent",
        "Rule Enforcement Agent",
        "Scam Detection Agent"
      ]
    },
    {
      "name": "Community Engagement",
      "roles": [
        "Engagement Agent",
        "Poll Creator",
        "Giveaway Manager",
        "Community Event Agent"
      ]
    },
    {
      "name": "Retention",
      "roles": [
        "Inactive Member Agent",
        "Cancellation Feedback Agent",
        "VIP Retention Agent"
      ]
    },
    {
      "name": "Server Administration",
      "roles": [
        "Channel Organization Agent",
        "Permission Review Agent",
        "Server Health Agent"
      ]
    }
  ],
  "Sales & Membership": [
    {
      "name": "Lead Management",
      "roles": [
        "Lead Identification Agent",
        "Lead Tracking Agent",
        "Lead Qualification Agent"
      ]
    },
    {
      "name": "Sales",
      "roles": [
        "Membership Information Agent",
        "Checkout Assistance Agent"
      ]
    },
    {
      "name": "Membership Management",
      "roles": [
        "Subscription Verification Agent",
        "VIP Role Assignment Agent",
        "Renewal Agent"
      ]
    },
    {
      "name": "Retention",
      "roles": [
        "Cancellation Analysis Agent",
        "Churn Prevention Agent",
        "Customer Feedback Agent"
      ]
    },
    {
      "name": "Referral Program",
      "roles": [
        "Referral Tracking Agent",
        "Referral Reward Agent",
        "Affiliate Management Agent"
      ]
    },
    {
      "name": "Revenue Reporting",
      "roles": [
        "Daily Revenue Agent",
        "Monthly Revenue Agent",
        "Membership Growth Agent"
      ]
    }
  ],
  "Sports Intelligence": [
    {
      "name": "Player Research",
      "roles": [
        "NBA Player Agent",
        "NFL Player Agent",
        "MLB Player Agent",
        "NHL Player Agent",
        "College Sports Agent"
      ]
    },
    {
      "name": "Team Research",
      "roles": [
        "Team Rankings Agent",
        "Defensive Rankings Agent",
        "Offensive Rankings Agent",
        "Matchup Research Agent"
      ]
    },
    {
      "name": "Injury Research",
      "roles": [
        "Injury Report Agent",
        "Starting Lineup Agent",
        "Player Availability Agent"
      ]
    },
    {
      "name": "Betting Market Research",
      "roles": [
        "Odds Comparison Agent",
        "Line Movement Agent",
        "Alternate Lines Agent",
        "Market Research Agent"
      ]
    },
    {
      "name": "Historical Research",
      "roles": [
        "Historical Hit Rate Agent",
        "Recent Performance Agent",
        "Season Statistics Agent"
      ]
    },
    {
      "name": "Source Verification",
      "roles": [
        "ESPN Verification Agent",
        "StatMuse Verification Agent",
        "Data Consistency Agent"
      ]
    }
  ],
  "Technology": [
    {
      "name": "Website Management",
      "roles": [
        "Website Maintenance Agent",
        "Landing Page Agent",
        "SEO Agent"
      ]
    },
    {
      "name": "Automation Engineering",
      "roles": [
        "Workflow Builder Agent",
        "Integration Agent",
        "API Monitoring Agent"
      ]
    },
    {
      "name": "Discord Technology",
      "roles": [
        "Discord Bot Developer",
        "Bot Maintenance Agent",
        "Server Integration Agent"
      ]
    },
    {
      "name": "Database Management",
      "roles": [
        "Play Database Agent",
        "Customer Database Agent",
        "Historical Records Agent"
      ]
    },
    {
      "name": "Security",
      "roles": [
        "Account Security Agent",
        "Permission Audit Agent",
        "Backup Agent"
      ]
    },
    {
      "name": "Troubleshooting",
      "roles": [
        "Error Detection Agent",
        "System Health Agent",
        "Incident Reporting Agent"
      ]
    }
  ],
  "Finance": [
    {
      "name": "Revenue",
      "roles": [
        "Subscription Revenue Agent",
        "Recurring Revenue Agent",
        "Refund Agent"
      ]
    },
    {
      "name": "Expenses",
      "roles": [
        "Advertising Expense Agent",
        "Software Expense Agent",
        "Operating Expense Agent"
      ]
    },
    {
      "name": "Profitability",
      "roles": [
        "Profit and Loss Agent",
        "Customer Acquisition Cost Agent",
        "Lifetime Value Agent"
      ]
    },
    {
      "name": "Forecasting",
      "roles": [
        "Revenue Forecast Agent",
        "Membership Growth Forecast Agent"
      ]
    },
    {
      "name": "Reporting",
      "roles": [
        "Daily Financial Report Agent",
        "Weekly Financial Report Agent",
        "Monthly Financial Report Agent"
      ]
    }
  ],
  "Customer Experience": [
    {
      "name": "Customer Feedback",
      "roles": [
        "Review Collection Agent",
        "Survey Agent",
        "Feedback Analysis Agent"
      ]
    },
    {
      "name": "Reputation",
      "roles": [
        "Reputation Monitoring Agent",
        "Public Comment Monitoring Agent"
      ]
    },
    {
      "name": "Customer Satisfaction",
      "roles": [
        "Customer Satisfaction Agent",
        "Complaint Resolution Agent"
      ]
    },
    {
      "name": "Community Research",
      "roles": [
        "Member Sentiment Agent",
        "Feature Request Agent"
      ]
    },
    {
      "name": "Brand Reputation",
      "roles": [
        "Brand Consistency Agent",
        "Public Relations Agent"
      ]
    }
  ],
  "Competitor Intelligence": [
    {
      "name": "Competitor Monitoring",
      "roles": [
        "Competitor Identification Agent",
        "Competitor Tracking Agent",
        "Discord Monitoring Agent",
        "Instagram Monitoring Agent",
        "X/Twitter Monitoring Agent",
        "TikTok Monitoring Agent",
        "Website Monitoring Agent",
        "Competitor Announcement Agent"
      ]
    },
    {
      "name": "Marketing Analysis",
      "roles": [
        "Advertising Strategy Agent",
        "Promotional Campaign Agent",
        "Social Media Strategy Agent",
        "Influencer Marketing Agent",
        "Giveaway Strategy Agent",
        "Referral Program Agent",
        "Brand Positioning Agent",
        "Customer Acquisition Strategy Agent",
        "Viral Content Analysis Agent"
      ]
    },
    {
      "name": "Product and Pricing Analysis",
      "roles": [
        "VIP Pricing Agent",
        "Membership Benefits Agent",
        "Product Comparison Agent",
        "Free Product Analysis Agent",
        "Premium Product Analysis Agent",
        "Subscription Model Agent",
        "Referral Pricing Agent",
        "Product Launch Agent"
      ]
    },
    {
      "name": "Performance Analysis",
      "roles": [
        "Content Engagement Agent",
        "Posting Frequency Agent",
        "Audience Growth Agent",
        "Estimated Conversion Agent",
        "Advertising Performance Agent",
        "Customer Sentiment Agent",
        "Competitor Strengths Agent",
        "Competitor Weaknesses Agent",
        "Industry Benchmarking Agent"
      ]
    },
    {
      "name": "Weakness and Opportunity Analysis",
      "roles": [
        "Customer Complaint Research Agent",
        "Negative Review Agent",
        "Service Gap Agent",
        "Pricing Opportunity Agent",
        "Product Gap Agent",
        "Content Gap Agent",
        "Customer Experience Comparison Agent",
        "Competitive Advantage Agent"
      ]
    },
    {
      "name": "Strategic Recommendations",
      "roles": [
        "Chief Competitive Strategy Agent",
        "Weekly Strategy Agent",
        "Marketing Improvement Agent",
        "Product Improvement Agent",
        "Pricing Recommendation Agent",
        "Social Media Improvement Agent",
        "Advertising Improvement Agent",
        "Customer Retention Improvement Agent",
        "Growth Opportunity Agent",
        "Priority Ranking Agent"
      ]
    },
    {
      "name": "Intelligence Reporting",
      "roles": [
        "Daily Competitor Briefing Agent",
        "Weekly Competitive Analysis Agent",
        "Monthly Market Strategy Agent"
      ]
    }
  ],
  "Business Development": [
    {
      "name": "Competitor and Industry Research",
      "roles": [
        "Industry Trend Agent",
        "Market Expansion Agent"
      ]
    },
    {
      "name": "Partnerships",
      "roles": [
        "Influencer Research Agent",
        "Partnership Outreach Agent",
        "Affiliate Research Agent"
      ]
    },
    {
      "name": "Product Development",
      "roles": [
        "New Product Ideas Agent",
        "Membership Feature Agent",
        "Product Improvement Agent"
      ]
    },
    {
      "name": "Growth Strategy",
      "roles": [
        "Expansion Strategy Agent",
        "New Platform Research Agent",
        "Strategic Partnership Agent"
      ]
    }
  ],
  "Compliance & Risk": [
    {
      "name": "Advertising Compliance",
      "roles": [
        "Platform Policy Agent",
        "Advertising Review Agent"
      ]
    },
    {
      "name": "Legal and Regulatory Research",
      "roles": [
        "State Regulations Research Agent",
        "Gambling Disclosure Agent"
      ]
    },
    {
      "name": "Data Integrity",
      "roles": [
        "Betting Record Audit Agent",
        "Results Verification Agent"
      ]
    },
    {
      "name": "Privacy and Security",
      "roles": [
        "Customer Data Protection Agent",
        "Access Control Agent"
      ]
    },
    {
      "name": "Responsible Gambling",
      "roles": [
        "Responsible Gambling Information Agent",
        "Member Safety Escalation Agent"
      ]
    }
  ]
};

function renderDepartments(data) {
  const requestRows = data.activity?.requests?.status === 'available' ? data.activity.requests.rows || [] : [];
  const jobRows = [
    ...(data.activity?.jobs?.status === 'available' ? data.activity.jobs.rows || [] : []),
    ...(data.activity?.delegations?.status === 'available' ? data.activity.delegations.rows || [] : []),
  ];
  const reviews = [...requestRows, ...jobRows].filter(row => ['completed', 'blocked'].includes(row.status))
    .sort((a, b) => (dateValue(b.finishedAt)?.getTime() || 0) - (dateValue(a.finishedAt)?.getTime() || 0));
  query('[data-department-grid]').innerHTML = departments.map(([name, purpose, workers]) =>
    '<article class="department"><span class="department-icon" aria-hidden="true"></span><h3>' + escapeHtml(name) +
    '</h3><p>' + escapeHtml(purpose) + '</p><small>' + (reviews.find(row => row.department === name) ? 'Read-only review: ' + escapeHtml(reviews.find(row => row.department === name).status) : workers.length ? 'Floor stations: ' + escapeHtml(workers.join(', ')) : 'Not active yet · no live worker receipt') + '</small>' +
    '<details><summary>See proposed roles</summary>' + (proposedRoles[name] || []).map((team) =>
      '<div class="department-team"><strong>' + escapeHtml(team.name) + '</strong>' + (team.roles.length ? '<ul>' + team.roles.map((role) =>
        '<li>' + escapeHtml(role) + '</li>').join('') + '</ul>' : '') + '</div>').join('') + '</details></article>'
  ).join('');
  query('[data-departments]').hidden = false;
}

function station(key, name, title, subtitle, status, detail, time, activityState = 'idle') {
  return '<article class="station" data-worker="' + escapeHtml(key) + '" data-state="' + escapeHtml(status[0]) + '" data-work-motion="' + escapeHtml(activityState) + '" tabindex="0" role="button" aria-label="' + escapeHtml(name + ', ' + title + ', ' + status[1]) + '">' +
    '<div class="worker-scene" aria-hidden="true"><div class="worker-platform"></div><div class="worker-console">' +
    '<strong class="console-name">' + escapeHtml(name) + '</strong><b class="console-status">' + escapeHtml(status[1]) + '</b>' +
    '<small class="console-detail">' + escapeHtml(detail) + '</small></div>' +
    '<div class="worker-bot"><span class="bot-antenna"></span><span class="bot-head"><i></i></span><span class="bot-body"><i></i></span>' +
    '<span class="bot-arm bot-arm-left"></span><span class="bot-arm bot-arm-right"></span><span class="bot-foot bot-foot-left"></span><span class="bot-foot bot-foot-right"></span></div>' +
    '<span class="worker-orb"></span></div><div class="station-copy"><div class="station-top"><div><span class="worker-name">' + escapeHtml(name) +
    '</span><h3>' + escapeHtml(title) + '</h3><small>' + escapeHtml(subtitle) + '</small></div><span class="status-chip">' +
    escapeHtml(status[1]) + '</span></div><p>' + escapeHtml(detail) + '</p><time>' + escapeHtml(time || 'No timestamp') + '</time></div></article>';
}

function stations(data) {
  const activity = data.activity;
  const pick = data.freePick;
  const reel = latest(activity?.reels);
  const review = latest(activity?.resultStories);
  const x = latest(activity?.xPosts);
  const calendar = latest(activity?.calendar);
  // An approved calendar upload or X queue entry is a real copy handoff.
  // It does not prove that a draft writer ran, so label only the recorded step.
  const copyHandoff = [
    ...(activity?.calendar?.status === 'available' ? activity.calendar.rows || [] : []).map((row) => ({ kind: 'calendar', row })),
    ...(activity?.xPosts?.status === 'available' ? activity.xPosts.rows || [] : []).map((row) => ({ kind: 'x', row }))
  ].filter((item) => item.row?.createdAt)
    .sort((a, b) => dateValue(b.row.createdAt) - dateValue(a.row.createdAt))[0];
  const copyTime = copyHandoff?.row.createdAt;
  const copyStatus = copyHandoff ? ['ok', 'Copy recorded'] : ['unknown', 'Unconnected'];
  const copyDetail = copyHandoff?.kind === 'calendar'
    ? 'Approved calendar copy and its media were stored for X and Instagram. Drafting activity before approval is not tracked.'
    : copyHandoff ? 'An approved X post was queued. Drafting activity before approval is not tracked.'
      : 'No approved copy handoff receipt is available.';
  const reports = activity?.agents?.status === 'available' ? activity.agents.rows || [] : [];
  const cmo = reports.find((report) => report.agent === 'cmo');
  const agentStatus = (report) => report?.status === 'completed' ? ['ok', 'Completed'] :
    report?.status === 'working' && !recent(report.occurredAt, 15) ? ['unknown', 'Stale report'] :
    report?.status === 'working' ? ['warn', 'Working'] :
    report?.status === 'scheduled' ? ['warn', 'Scheduled'] :
    report?.status === 'blocked' ? ['error', 'Blocked'] : ['unknown', 'Unconnected'];
  const agentStation = (key, name, report) => station(key, name, 'Grok Bot desk', 'KBH STATUS FEED',
    agentStatus(report),
    report ? report.summary : 'No KBH-only status receipt. Grok Bot chat is not copied into this room.',
    report?.occurredAt ? azTime(report.occurredAt) : null,
    report ? workState(report.status, report.occurredAt) : 'idle');
  const pickIsCurrent = pick?.publishedDate === pacificToday();
  const pickStatus = pickIsCurrent ? ['ok', 'Available'] : ['unknown', 'No current-day pick'];
  const stalePendingReel = pick?.publishedDate && !pickIsCurrent && pick.instagramReelStatus === 'pending';
  const reelStatus = stalePendingReel ? ['unknown', 'No current-day pick'] :
    pick?.instagramConnectionStatus === 'expired' ? ['error', 'Token expired'] :
    stateFor(pick?.instagramReelStatus || reel?.state);
  const requestRows = [
    ...(activity?.requests?.status === 'available' ? activity.requests.rows || [] : []),
    ...(activity?.delegations?.status === 'available' ? (activity.delegations.rows || []).map(row => ({...row, id: row.parentId + '/' + row.workflow})) : []),
  ].sort((a, b) => (dateValue(b.startedAt || b.createdAt)?.getTime() || 0) - (dateValue(a.startedAt || a.createdAt)?.getTime() || 0));
  const reviewStation = (key, name, title, workflow) => {
    const receipt = requestRows.find(row => row.workflow === workflow);
    const state = receipt?.status === 'completed' ? ['ok', 'Completed'] : receipt?.status === 'blocked' ? ['error', 'Blocked'] :
      receipt?.status === 'running' ? ['warn', 'Working'] : receipt?.status === 'queued' ? ['warn', 'Scheduled'] : activity?.requests?.status === 'available' || activity?.delegations?.status === 'available' ? ['unknown', 'No review yet'] : ['unknown', 'Unavailable'];
    const when = receipt?.finishedAt || receipt?.startedAt || receipt?.createdAt;
    const detail = receipt ? (receipt.summary || 'Review requested; awaiting the next queue check.') + ' Event ID: ' + receipt.id :
      activity?.requests?.status === 'available' ? 'No owner-requested review receipt yet.' : 'Review receipts are unavailable.';
    return station(key, name, title, 'READ-ONLY REVIEW', state, detail, when ? azTime(when) : null,
      receipt?.status === 'running' && recent(receipt.startedAt, 15) ? 'working' : workState(receipt?.status, when));
  };
  const cells = [
    agentStation('cmo', 'CMO', cmo),
    station('source', 'Scout', 'Free Pick source', 'VERIFIED INPUT', pickStatus,
      pick ? 'Latest Free Pick: ' + (pick.publishedDate || 'date unavailable') + (pickIsCurrent ? '.' : '. No pick published for today.') : 'No current Free Pick receipt is available.',
      pick?.updatedAt ? azTime(pick.updatedAt) : null, pickIsCurrent && recent(pick?.updatedAt, 5) ? 'recent' : 'idle'),
    station('script', 'Scribe', 'Copy handoff', 'APPROVED COPY', copyStatus,
      copyDetail, copyTime ? azTime(copyTime) : null, recent(copyTime, 5) ? 'recent' : 'idle'),
    station('render', 'Frame', 'Video render', 'REEL ASSET', pickIsCurrent && pick?.reelUrl ? ['ok', 'Asset ready'] : ['unknown', 'No current-day asset'],
      pickIsCurrent && pick?.reelUrl ? 'A Reel asset exists for today’s Free Pick.' : 'No Reel asset for a Free Pick published today.',
      pick?.updatedAt ? azTime(pick.updatedAt) : null, pickIsCurrent && pick?.reelUrl && recent(pick?.updatedAt, 5) ? 'recent' : 'idle'),
    station('review', 'Proof', 'Review desk', 'RESULT STORY', stateFor(review?.state),
      review ? 'Latest result story: ' + (review.state || 'state unavailable') + '.' : 'No result-story review receipt is available.',
      review?.createdAt ? azTime(review.createdAt) : null, workState(review?.state, review?.createdAt)),
    station('x', 'Relay', 'X publishing', 'SOCIAL POST', stateFor(x?.status || pick?.xStatus),
      x ? 'Latest queued X item: ' + (x.status || 'state unavailable') + '.' : 'No X publishing receipt is available.',
      x?.publishedAt || x?.scheduledAt ? azTime(x.publishedAt || x.scheduledAt) : null, workState(x?.status, x?.publishedAt || x?.scheduledAt)),
    station('instagram', 'Loop', 'Instagram Reels', 'DELIVERY', reelStatus,
      stalePendingReel ? 'The latest Free Pick is from ' + pick.publishedDate + '. Its pending Reel cannot auto-post on a later Pacific day.' :
      pick?.instagramConnectionStatus === 'expired' ? 'Instagram connection expired. Reconnect the account before publishing.' :
        reel ? 'Latest Reel delivery: ' + (reel.state || 'state unavailable') + '.' : 'No Reel delivery receipt is available.',
      reel?.publishedAt || reel?.attemptedAt ? azTime(reel.publishedAt || reel.attemptedAt) : null, workState(pick?.instagramReelStatus || reel?.state, reel?.attemptedAt || reel?.publishedAt)),
    reviewStation('tech', 'Tech', 'X API health', 'technology_review'),
    reviewStation('sports', 'Sports', 'College refresh', 'sports_review'),
    reviewStation('care', 'Care', 'Email delivery', 'experience_review'),
    reviewStation('risk', 'Risk', 'Referral flags', 'integrity_review'),
    reviewStation('leads', 'Leads', 'Free Pick forms', 'leads_review'),
    reviewStation('radar', 'Radar', 'Public peer pages', 'competitor_review'),
    reviewStation('growth', 'Growth', 'Peer positioning', 'business_review'),
    reviewStation('acquisition', 'Acquisition', 'Source events', 'acquisition_review'),
  ];
  // Decorative hub from the visual reference. It is not an agent or work status.
  cells.splice(4, 0, `<div class="room-brain" aria-hidden="true"><div class="brain-halo"></div><div class="brain-art"><svg viewBox="0 0 180 150" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M90 116C78 128 59 118 59 105C42 107 32 93 37 80C20 72 24 51 40 46C38 30 54 20 68 25C73 11 87 13 90 23C93 13 107 11 112 25C126 20 142 30 140 46C156 51 160 72 143 80C148 93 138 107 121 105C121 118 102 128 90 116Z" stroke="currentColor" stroke-width="4" stroke-linejoin="round"/><path d="M90 24V115M68 27C66 39 77 42 83 43M43 47C55 43 62 49 63 59M38 80C50 75 62 80 66 89M61 104C65 94 77 91 84 96M112 27C114 39 103 42 97 43M137 47C125 43 118 49 117 59M142 80C130 75 118 80 114 89M119 104C115 94 103 91 96 96" stroke="currentColor" stroke-width="4" stroke-linecap="round"/></svg></div><div class="brain-pedestal"><span>KBH HUB</span></div></div>`);
  query('[data-stations]').innerHTML = cells.join('');
  const activeCount = query('[data-stations]').querySelectorAll('[data-work-motion="working"], [data-work-motion="recent"]').length;
  query('[data-room]').dataset.liveActivity = activeCount ? 'true' : 'false';
  query('[data-wall-status]').textContent = activeCount ? activeCount + ' RECENT WORK SIGNAL' + (activeCount === 1 ? '' : 'S') : 'NO RECENT WORK SIGNALS';
  selectWorker(selectedWorker || 'source', false);
  const connection = query('[data-connection]');
  connection.textContent = activity ? 'Live' : 'Offline';
  connection.dataset.state = activity ? 'ready' : 'error';
}

const camera = {
  index: 0, playing: false, timer: null, panX: 0, panY: 0, zoom: 1, dragging: false
};
const workerKeys = ['cmo', 'source', 'script', 'render', 'review', 'x', 'instagram', 'tech', 'sports', 'care', 'risk', 'leads', 'radar', 'growth', 'acquisition'];
let selectedWorker = '';
let cameraInitialized = false;
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const mobileFloor = window.matchMedia('(max-width: 720px)');

function applyCamera() {
  const world = query('[data-floor-world]');
  world.style.setProperty('--pan-x', camera.panX + 'px');
  world.style.setProperty('--pan-y', camera.panY + 'px');
  world.style.setProperty('--zoom', String(camera.zoom));
}

function cameraFocus(key) {
  if (reducedMotion.matches) return;
  const viewport = query('[data-floor-viewport]');
  const world = query('[data-floor-world]');
  const stationNode = query('[data-worker="' + key + '"]');
  if (!stationNode) return;
  const grid = query('[data-stations]');
  viewport.dataset.showAll = 'false';
  camera.zoom = mobileFloor.matches ? 0.72 : 1.22;
  const x = grid.offsetLeft + stationNode.offsetLeft + stationNode.offsetWidth / 2;
  const y = grid.offsetTop + stationNode.offsetTop + stationNode.offsetHeight / 2;
  const targetX = Math.round(viewport.clientWidth / 2 - x * camera.zoom);
  const targetY = Math.round(viewport.clientHeight / 2 - y * camera.zoom);
  camera.panX = mobileFloor.matches ? Math.max(Math.min(0, viewport.clientWidth - world.offsetWidth * camera.zoom), Math.min(0, targetX)) : targetX;
  camera.panY = mobileFloor.matches ? Math.max(Math.min(0, viewport.clientHeight - world.offsetHeight * camera.zoom), Math.min(0, targetY)) : targetY;
  world.classList.add('camera-moving');
  applyCamera();
}

function selectWorker(key, moveCamera = true) {
  const node = query('[data-worker="' + key + '"]');
  if (!node) return;
  selectedWorker = key;
  camera.index = workerKeys.indexOf(key);
  for (const stationNode of query('[data-stations]').children) stationNode.dataset.selected = stationNode === node ? 'true' : 'false';
  query('[data-inspector-name]').textContent = node.querySelector('.worker-name').textContent;
  query('[data-inspector-job]').textContent = node.querySelector('h3').textContent;
  query('[data-inspector-state]').textContent = node.querySelector('.status-chip').textContent;
  query('[data-inspector-state]').dataset.state = node.dataset.state;
  query('[data-inspector-detail]').textContent = node.querySelector('p').textContent;
  query('[data-inspector-time]').textContent = node.querySelector('time').textContent;
  query('[data-camera-label]').textContent = !moveCamera && query('[data-floor-viewport]').dataset.showAll === 'true'
    ? 'Full floor' : (camera.playing ? 'Touring: ' : 'Viewing: ') + node.querySelector('.worker-name').textContent;
  if (moveCamera) cameraFocus(key);
}

function stopTour() {
  camera.playing = false;
  clearInterval(camera.timer);
  camera.timer = null;
  query('[data-camera-toggle]').textContent = 'Play tour';
  query('[data-camera-toggle]').setAttribute('aria-pressed', 'false');
  if (selectedWorker) selectWorker(selectedWorker, false);
}

function startTour() {
  if (reducedMotion.matches || document.hidden) return;
  stopTour();
  camera.playing = true;
  query('[data-camera-toggle]').textContent = 'Pause tour';
  query('[data-camera-toggle]').setAttribute('aria-pressed', 'true');
  selectWorker(workerKeys[camera.index]);
  camera.timer = setInterval(() => {
    if (document.hidden) return;
    selectWorker(workerKeys[(camera.index + 1) % workerKeys.length]);
  }, 6200);
}

function showAll() {
  stopTour();
  const viewport = query('[data-floor-viewport]');
  viewport.dataset.showAll = 'true';
  if (mobileFloor.matches) {
    const world = query('[data-floor-world]');
    const scale = viewport.clientWidth / world.offsetWidth;
    viewport.style.setProperty('--overview-scale', String(scale));
    viewport.style.setProperty('--overview-height', Math.ceil(world.offsetHeight * scale) + 'px');
  }
  camera.panX = 0; camera.panY = 0; camera.zoom = 1;
  query('[data-floor-world]').classList.add('camera-moving');
  applyCamera();
  query('[data-camera-label]').textContent = 'Full floor';
}

query('[data-stations]').addEventListener('click', (event) => {
  const node = event.target.closest('[data-worker]');
  if (!node || camera.dragging) return;
  stopTour();
  selectWorker(node.dataset.worker);
});
query('[data-stations]').addEventListener('keydown', (event) => {
  if (!['Enter', ' '].includes(event.key)) return;
  const node = event.target.closest('[data-worker]');
  if (!node) return;
  event.preventDefault(); stopTour(); selectWorker(node.dataset.worker);
});
query('[data-camera-prev]').addEventListener('click', () => { stopTour(); selectWorker(workerKeys[(camera.index + workerKeys.length - 1) % workerKeys.length]); });
query('[data-camera-next]').addEventListener('click', () => { stopTour(); selectWorker(workerKeys[(camera.index + 1) % workerKeys.length]); });
query('[data-camera-toggle]').addEventListener('click', () => camera.playing ? stopTour() : startTour());
query('[data-camera-reset]').addEventListener('click', showAll);

const viewport = query('[data-floor-viewport]');
let dragStart = null;
viewport.addEventListener('pointerdown', (event) => {
  if (event.pointerType === 'touch' || mobileFloor.matches || reducedMotion.matches) return;
  stopTour();
  dragStart = { x: event.clientX, y: event.clientY, panX: camera.panX, panY: camera.panY };
  camera.dragging = false;
  query('[data-floor-world]').classList.remove('camera-moving');
  viewport.setPointerCapture(event.pointerId);
});
viewport.addEventListener('pointermove', (event) => {
  if (!dragStart) return;
  const dx = event.clientX - dragStart.x;
  const dy = event.clientY - dragStart.y;
  if (Math.abs(dx) + Math.abs(dy) > 5) camera.dragging = true;
  camera.panX = dragStart.panX + dx;
  camera.panY = dragStart.panY + dy;
  applyCamera();
});
viewport.addEventListener('pointerup', () => { dragStart = null; setTimeout(() => { camera.dragging = false; }, 0); });
viewport.addEventListener('pointercancel', () => { dragStart = null; camera.dragging = false; });
window.addEventListener('resize', () => { if (reducedMotion.matches || query('[data-floor-viewport]').dataset.showAll === 'true') showAll(); else if (selectedWorker) cameraFocus(selectedWorker); });
reducedMotion.addEventListener('change', () => { if (reducedMotion.matches) showAll(); });

function renderActivity(data) {
  const activity = data.activity;
  const events = [];
  function add(source, label, name, timeKey, statusKey) {
    if (source?.status !== 'available') return;
    for (const row of source.rows || []) {
      const when = row[timeKey] || row.scheduledAt || row.createdAt || row.claimedAt || row.startedAt;
      if (!dateValue(when)) continue;
      events.push({ label, name: name(row), state: row[statusKey] || 'unknown', when, eventId: label === 'REQUEST' ? row.id : label === 'DELEGATED CHECK' ? row.parentId + '/' + row.workflow : null });
    }
  }
  add(activity?.xPosts, 'X POST', (row) => 'X item ' + String(row.id || '').slice(0, 30), 'publishedAt', 'status');
  add(activity?.reels, 'REEL', (row) => 'Free Pick ' + (row.operatingDate || 'date unavailable'), 'publishedAt', 'state');
  add(activity?.resultStories, 'STORY', (row) => 'Result story ' + String(row.pickId || '').slice(0, 24), 'publishedAt', 'state');
  add(activity?.truck, 'TRUCK', (row) => 'Road to the Truck ' + (row.platform || 'post'), 'postedAt', 'status');
  add(activity?.delegations, 'DELEGATED CHECK', (row) => row.department + ': ' + (row.summary || 'Review in progress'), 'finishedAt', 'status');
  add(activity?.requests, 'REQUEST', (row) => row.department + ': ' + (row.summary || 'Review queued') +
    (row.workflow === 'executive_review' && dateValue(row.finishedAt) && dateValue(row.finishedAt) < new Date('2026-12-08T23:33:34Z')
      ? ' Earlier runs did not escalate held content or delivery errors; check the department receipts.' : ''), 'finishedAt', 'status');
  add(activity?.jobs, 'JOB', (row) => row.department + ': ' + (row.summary || 'Workflow started'), 'finishedAt', 'status');
  add(activity?.briefings, 'BRIEFING', (row) => row.summary || 'Briefing run started', 'finishedAt', 'status');
  add(activity?.agents, 'GROK BOT', (row) => row.agent.toUpperCase() + ': ' + row.summary, 'occurredAt', 'status');
  events.sort((a, b) => dateValue(b.when) - dateValue(a.when));
  query('[data-activity-count]').textContent = events.length ? events.length + ' recent receipts' : 'No receipts';
  query('[data-activity]').innerHTML = events.length ? events.slice(0, 18).map((event) =>
    '<div class="activity-item"><span class="kind">' + escapeHtml(event.label) + '</span><div><strong>' +
    escapeHtml(event.name) + '</strong><small>' + escapeHtml(event.state.replaceAll('_', ' ')) + (event.eventId ? ' · eventId: ' + escapeHtml(event.eventId) : '') + '</small></div><time>' +
    escapeHtml(azTime(event.when)) + '</time></div>').join('') :
    '<p class="empty">No publisher receipts are available yet. The room will show them as they arrive.</p>';
}

function renderScheduled(data) {
  const source = data.activity?.calendar;
  const now = Date.now();
  const upcoming = source?.status === 'available' ? (source.rows || []).filter((row) => {
    const time = dateValue(row.scheduledAt);
    return time && time.getTime() > now && ['approved', 'scheduled', 'pending'].some((value) =>
      [row.xState, row.igState].includes(value));
  }).sort((a, b) => dateValue(a.scheduledAt) - dateValue(b.scheduledAt)).slice(0, 8) : [];
  query('[data-scheduled]').innerHTML = source?.status !== 'available' ?
    '<p class="empty">Calendar data unavailable.</p>' : upcoming.length ? upcoming.map((row) =>
      '<div class="scheduled-item"><strong>' + escapeHtml(azTime(row.scheduledAt)) + '</strong><small>X: ' +
      escapeHtml(row.xState || 'none') + ' · Instagram: ' + escapeHtml(row.igState || 'none') + '</small></div>').join('') :
      '<p class="empty">No approved upcoming calendar receipts.</p>';
}

function renderOwnerAttention(data) {
  const target = query('[data-owner-attention]');
  const requests = data.activity?.requests;
  const children = data.activity?.delegations;
  if (requests?.status !== 'available') { target.innerHTML = '<p>Executive review receipts are unavailable.</p>'; return; }
  const run = (requests.rows || []).filter(row => row.workflow === 'executive_review')
    .sort((a,b) => (dateValue(b.createdAt)?.getTime() || 0) - (dateValue(a.createdAt)?.getTime() || 0))[0];
  if (!run) { target.innerHTML = '<p>No executive review has run yet.</p>'; return; }
  if (['queued','running'].includes(run.status)) { target.innerHTML = '<p>The latest executive review is in progress. Refresh for its results.</p>'; return; }
  if (children?.status !== 'available') { target.innerHTML = '<p>Department findings are unavailable.</p>'; return; }
  const findings = (children.rows || []).filter(row => row.parentId === run.id && row.status === 'blocked');
  if (run.status === 'blocked' && !findings.length) { target.innerHTML = '<p>This run is blocked, but its department findings are unavailable.</p>'; return; }
  if (!findings.length) {
    const legacy = dateValue(run.finishedAt) && dateValue(run.finishedAt) < new Date('2026-12-08T23:33:34Z');
    target.innerHTML = legacy ? '<p>This older review did not escalate held content or delivery errors. Run a fresh review.</p>' : '<p>No owner-attention findings in the latest executive review.</p>';
    return;
  }
  target.innerHTML = '<p>' + findings.length + ' check' + (findings.length === 1 ? '' : 's') + ' need attention in the latest executive review.</p>' +
    findings.map(row => '<div class="attention-item"><strong>' + escapeHtml(row.department) + '</strong><p>' + escapeHtml(row.summary || 'Review blocked; see its receipt.') + '</p></div>').join('');
}

function render(data) {
  query('[data-observed]').textContent = azTime(data.observedAt);
  query('[data-refresh-note]').textContent = 'Refreshes automatically while this page is open.';
  query('[data-refresh]').textContent = 'Refresh';
  query('[data-login-panel]').hidden = true;
  query('[data-room]').hidden = false;
  query('[data-lower]').hidden = false;
  stations(data);
  if (!cameraInitialized) {
    cameraInitialized = true;
    if (!reducedMotion.matches) startTour();
    else showAll();
  }
  renderActivity(data);
  const shownRequest = displayedRequestId && data.activity?.requests?.status === 'available'
    ? (data.activity.requests.rows || []).find(row => row.id === displayedRequestId) : null;
  if (shownRequest && ['completed', 'blocked'].includes(shownRequest.status)) {
    query('[data-task-status]').textContent = 'Review ' + shownRequest.status + '. eventId: ' + displayedRequestId + '. See receipts for results.';
  }
  renderScheduled(data);
  renderOwnerAttention(data);
  renderDepartments(data);
  query('[data-status]').textContent = data.status === 'available' ? 'Live publisher snapshot loaded.' :
    'Publisher records are unavailable. The room will retry automatically.';
}

let loading = false;
function showSignIn(message = 'Sign in required') {
  query('[data-room]').hidden = true;
  query('[data-lower]').hidden = true;
  query('[data-departments]').hidden = true;
  query('[data-login-panel]').hidden = false;
  query('[data-observed]').textContent = message;
  query('[data-refresh-note]').textContent = 'Sign in to load live data.';
  query('[data-refresh]').textContent = 'Sign in';
  query('[data-connection]').dataset.state = 'error';
  query('[data-connection]').textContent = 'Sign in';
}
async function load() {
  if (!token) { showSignIn(); return; }
  if (loading) return;
  loading = true;
  try {
    const response = await fetch(config.workerOrigin + '/admin/war-room', {
      headers: { Authorization: 'Bearer ' + token }, cache: 'no-store'
    });
    if (response.status === 401) {
      token = '';
      localStorage.removeItem('kbh.admin.session');
      sessionStorage.removeItem('kbh.admin.session');
      showSignIn('Session expired');
      throw new Error('Your admin session expired. Sign in again.');
    }
    if (!response.ok) throw new Error('The war room could not load. Try Refresh.');
    render(await response.json());
  } catch (error) {
    query('[data-status]').textContent = error.message;
    const connection = query('[data-connection]');
    if (token) {
      connection.dataset.state = 'error';
      connection.textContent = 'Offline';
      query('[data-observed]').textContent = 'Could not refresh';
    }
  } finally { loading = false; }
}

const pendingTaskIds = {};
document.querySelectorAll('[data-task]').forEach((button) => button.addEventListener('click', async () => {
  const workflow = button.dataset.task;
  if (!token) { showSignIn(); return; }
  const status = query('[data-task-status]');
  const requestId = pendingTaskIds[workflow] || (pendingTaskIds[workflow] = crypto.randomUUID());
  button.disabled = true; status.textContent = 'Requesting review…';
  try {
    const response = await fetch(config.workerOrigin + '/admin/war-room/request', {
      method:'POST', headers:{Authorization:'Bearer ' + token,'Content-Type':'application/json'},
      body:JSON.stringify({workflow,requestId})
    });
    if (response.status === 401) { token = ''; localStorage.removeItem('kbh.admin.session'); sessionStorage.removeItem('kbh.admin.session'); showSignIn('Session expired'); throw new Error('Sign in again to request a review.'); }
    if (!response.ok) throw new Error('Could not queue the review. Try again.');
    const result = await response.json();
    delete pendingTaskIds[workflow];
    displayedRequestId = requestId;
    status.textContent = result.status === 'duplicate' ? 'Existing request: ' + result.jobStatus + '. eventId: ' + requestId : 'Review queued. eventId: ' + requestId + '. The review is starting; refresh to see its result.';
    await load();
  } catch (error) { status.textContent = error.message || 'Could not queue the review. Try again.'; }
  finally { button.disabled = false; }
}));

query('[data-refresh]').addEventListener('click', () => {
  if (!token) location.assign(config.workerOrigin + '/admin/login');
  else void load();
});
if (!token) showSignIn();
else void load();
setInterval(() => { if (!document.hidden) void load(); }, 60_000);
