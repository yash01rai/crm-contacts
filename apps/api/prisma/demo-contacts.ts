import type { Prisma } from '../src/generated/prisma/client.js'

// Extra contacts for trying the interface at a realistic size. Tests skip this set and use the
// 18 fixtures in seed.ts, so names and counts here can change without breaking them.
export interface DemoContact {
  firstName: string
  lastName: string
  company: string | null
  email: string | null
  phone: string | null
  tags: string[]
  createdAt: Date
  activities: Prisma.ContactActivityCreateWithoutContactInput[]
}

const day = 86_400_000
const start = Date.UTC(2026, 0, 12, 9)
const tagNames: Record<string, string> = { customer: 'Customer', lead: 'Lead', prospect: 'Prospect', vip: 'VIP' }

// More companies than the filter menu can show at once.
const companies = [
  'Alder & Finch', 'Brightwater Logistics', 'Cobalt Robotics', 'Copperline Coffee', 'Evergreen Supply',
  'Fieldwork Studio', 'Foxglove Dental', 'Granite Peak Outfitters', 'Harbor Labs', 'Juniper Legal',
  'Kestrel Aviation', 'Lantern Books', 'Meridian Property Group', 'Northline Health', 'Oak & Ember',
  'Pinecrest Veterinary', 'Quarry Street Bakery', 'Redwood Analytics', 'Saltmarsh Kitchens', 'Tidewater Marine',
]
const tagSets = [
  ['lead'], ['customer'], ['prospect'], ['customer', 'vip'], ['lead'], [], ['customer'], ['prospect', 'vip'], ['lead'],
]
const areaCodes = ['212', '312', '617', '503', '206']

const names = [
  'Aaliyah Brooks', 'Aarav Mehta', 'Adriana Lopes', 'Aiden Walsh', 'Alejandra Ruiz', 'Amelia Hart', 'Andre Baptiste',
  'Anneliese Vogt', 'Arjun Nair', 'Astrid Berg', 'Beatriz Santos', 'Benjamin Adler', 'Bianca Romano', 'Caleb Foster',
  'Camila Torres', 'Cedric Moreau', 'Chidi Eze', 'Clara Jensen', 'Connor Doyle', 'Daniela Rossi', 'Darius Webb',
  'Deepika Rao', 'Diego Navarro', 'Eleanor Pryce', 'Elias Haddad', 'Emeka Obi', 'Esther Cohen', 'Fatima Zahra',
  'Felix Brandt', 'Fiona Gallagher', 'Freya Olsen', 'George Papadakis', 'Grace Liu', 'Hamza Qureshi', 'Helena Novak',
  'Hiroshi Sato', 'Hugo Lambert', 'Ines Carvalho', 'Isaac Mensah', 'Isla Campbell', 'Ivan Horvat', 'Jasmine Patel',
  'Javier Ortega', 'Joanna Kowalska', 'Kai Nakamura', 'Karim Aziz', 'Katarina Weiss', 'Kofi Asante', 'Lars Eriksen',
  'Layla Hussein', 'Leo Fischer', 'Lina Schmidt', 'Lucas Ferreira', 'Maeve Byrne', 'Malik Johnson', 'Marcus Reid',
  'Maria Gonzalez', 'Maria Gonzalez', 'Mei Chen', 'Mila Petrovic', 'Mohammed Khan', 'Naomi Osei', 'Nathan Clarke',
  'Nina Volkov', 'Noah Bennett', 'Olivia Grant', 'Omar Farouk', 'Paloma Vega', 'Patrick Nolan', 'Quinn Harper',
  'Rafael Mendes', 'Rania Khoury', 'Rohan Gupta', 'Rosa Marino', 'Ryan Mitchell', 'Sakura Ito', 'Samuel Okoro',
  'Sana Malik', 'Sebastian Krause', 'Simone Dubois', 'Sofia Andersson', 'Stefan Ionescu', 'Tariq Rahman',
  'Tessa van Dijk', 'Theo Marshall', 'Uma Krishnan', 'Valentina Cruz', 'Victor Hugo Almeida', 'Wanjiru Kamau',
  'William Zhang', 'Xavier Bell', 'Yara Mansour', 'Yusuf Demir', 'Zainab Bello',
]

function typical(name: string, index: number): DemoContact {
  const [firstName = '', ...rest] = name.split(' ')
  const lastName = rest.join(' ')
  const tags = tagSets[index % tagSets.length] ?? []
  // Three or four contacts share each creation date, spread from January to December.
  const createdAt = new Date(start + Math.floor(index / 3.5) * 12 * day)
  const local = `${firstName}.${lastName}`.toLowerCase().replace(/\s/g, '')
  return {
    firstName, lastName, tags, createdAt,
    company: index % 11 === 10 ? null : companies[(index * 7) % companies.length] ?? null,
    // The number keeps emails unique when two people share a name.
    email: index % 13 === 12 ? null : `${local}.${index + 19}@example.com`,
    phone: index % 9 === 8 ? null
      : `+1 (${areaCodes[index % areaCodes.length]}) 555-${String(100 + index).padStart(4, '0')}`,
    // A third of contacts start with history, so both states of the activity panel are easy to find.
    activities: index % 3 ? [] : [
      ...tags.map((tag, step) => ({
        type: 'TAG_ADDED' as const, tagName: tagNames[tag], createdAt: new Date(createdAt.getTime() + (step + 1) * 3_600_000),
      })),
      { type: 'CONTACT_UPDATED', createdAt: new Date(createdAt.getTime() + 2 * day) },
    ],
  }
}

// Unusual but valid records that stress wrapping, truncation, missing values and search.
const edgeCases: DemoContact[] = [
  {
    firstName: 'Maximiliana Alexandrina', lastName: 'Featherstonehaugh-Montgomery',
    company: 'International Consortium for Sustainable Architecture and Regional Planning',
    email: 'maximiliana.alexandrina.featherstonehaugh-montgomery@regional-planning.example.com',
    phone: '+44 20 7946 0123', tags: ['customer', 'lead', 'prospect', 'vip'],
  },
  { firstName: 'Bo', lastName: 'Li', company: 'Q', email: 'b@example.com', phone: '555-0142', tags: ['lead'] },
  { firstName: 'Priyanka', lastName: 'No-Details', company: null, email: null, phone: null, tags: [] },
  { firstName: 'Zoë', lastName: 'Núñez-Åkerström', company: 'Café Olé', email: 'zoe.nunez@example.com', phone: '+46 8 555 010 21', tags: ['prospect'] },
  { firstName: 'Siobhán', lastName: "O'Sullivan", company: "O'Sullivan & Daughters", email: 'siobhan@example.com', phone: '+353 20 910 0123', tags: ['customer'] },
  { firstName: '美咲', lastName: '田中', company: 'Lantern Books', email: 'misaki.tanaka@example.com', phone: '+81 3 5550 0123', tags: ['vip'] },
  {
    // More events than the panel shows, to check that only the latest 20 appear.
    firstName: 'Busy', lastName: 'Timeline', company: 'Redwood Analytics', email: 'busy.timeline@example.com',
    phone: '+1 (206) 555-0199', tags: ['customer'], history: 24,
  },
  { firstName: 'Email', lastName: 'Only', company: null, email: 'email.only@example.com', phone: null, tags: ['lead'] },
].map(({ history = 0, ...contact }: Omit<DemoContact, 'createdAt' | 'activities'> & { history?: number }) => {
  const createdAt = new Date(Date.UTC(2026, 10, 24, 9))
  return {
    ...contact, createdAt,
    activities: Array.from({ length: history }, (_, step) => ({
      type: 'CONTACT_UPDATED' as const, createdAt: new Date(createdAt.getTime() + (step + 1) * day / 2),
    })),
  }
})

export const demoContacts = [...names.map(typical), ...edgeCases]
