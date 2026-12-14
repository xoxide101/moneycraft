// Test library: a project that is not a book. Moving a workshop from a garage
// to a rented unit. Three groups, and thought chains that run through them: a
// question, a test, the answer, then the next question. The strings between the
// cards are the chains.

export const projects = [
  {
    group: 'The brief',
    topics: [
      ['Why move', 'The garage is 18 m². Two benches, the saw and the dust do not fit. This is a move, not an extension.'],
      ['The limit', 'Nine weeks. The lease on the garage ends on 30 September, and the landlord wants the keys back.'],
      ['The budget', '£4,200 in all: deposit £1,800, power £900, transport £600, shelves £500, and £400 spare.'],
      ['The must-keep', 'The lathe, the bench, the saw and the hand-tool wall. Everything else can go in a skip.'],
      ['The date', 'Move the heavy things in one day, with four people and a tail-lift van.'],
      ['The measure', 'Floor 17 m², door 2.4 m wide, 3-phase power, 6 m from the roller door to the benches.'],
    ],
  },
  {
    group: 'The chains',
    topics: [
      ['Chain 1, the question', 'One unit or two? A bigger unit costs £180 more a month. Two units cost two rents and one more trip each week.'],
      ['Chain 1, the test', 'Count the trips: 3 a week at 25 minutes is 6.5 hours a month. Two units save no trip, so they save no hour.'],
      ['Chain 1, the answer', 'One unit of 17 m². The extra £180 buys back the hours and the wall for the hand tools.'],
      ['Chain 2, the question', 'Can the saw run on the single-phase supply? The motor plate says 3 kW at 230 V.'],
      ['Chain 2, the test', '3 kW at 230 V pulls 13 A. The unit has one 16 A circuit and a 13 A plug in the wall.'],
      ['Chain 2, the answer', 'Run the saw alone on that circuit. Ask for a 32 A supply only if the unit already has the cable.'],
    ],
  },
  {
    group: 'What can go wrong',
    topics: [
      ['It rains on the day', 'Book the van for two days. It costs £60 more and saves the whole plan.'],
      ['The floor is not level', 'Check with a 2 m level before the deposit. A 10 mm step moves the saw by hand.'],
      ['The power is not there', 'Ask for the last three bills of the unit. A workshop and a bakery do not pull the same load.'],
      ['The door is too small', 'Measure the widest thing first, then the door. The bench is 2.2 m long and 0.9 m wide.'],
      ['The move costs more', 'Keep the £400. A tail lift is £90 and a stair fee is £40.'],
      ['The first job does not fit', 'Set one bench first. The first job needs the bench and the saw, and nothing else.'],
    ],
  },
];
