import type { CurriculumConfig, Difficulty, GradeOption, Question, SubjectId } from '../types/game.ts';

export const GRADES: GradeOption[] = [
  { id: 'pri1', label: 'Primary 1', group: 'pri1-3', enabled: true },
  { id: 'pri2', label: 'Primary 2', group: 'pri1-3', enabled: true },
  { id: 'pri3', label: 'Primary 3', group: 'pri1-3', enabled: true },
  { id: 'pri4', label: 'Primary 4', group: 'pri4-6', enabled: true },
  { id: 'pri5', label: 'Primary 5', group: 'pri4-6', enabled: true },
  { id: 'pri6', label: 'Primary 6', group: 'pri4-6', enabled: true },
  { id: 'jss1', label: 'JSS1', group: 'jss1-3', enabled: true },
  { id: 'jss2', label: 'JSS2', group: 'jss1-3', enabled: true },
  { id: 'jss3', label: 'JSS3', group: 'jss1-3', enabled: true },
];

export const GENERAL_MATH_TOPICS = [
  { id: 'addition', label: 'Addition' },
  { id: 'subtraction', label: 'Subtraction' },
  { id: 'multiplication', label: 'Multiplication' },
  { id: 'division', label: 'Division' },
  { id: 'simpleEquations', label: 'Simple Equations' },
  { id: 'algebra', label: 'Algebra' },
  { id: 'fractions', label: 'Fractions' },
  { id: 'percentages', label: 'Percentages' },
  { id: 'wordProblems', label: 'Word Problems' },
  { id: 'indices', label: 'Indices' },
];

export const GENERAL_ENGLISH_TOPICS = [
  { id: 'vocabulary', label: 'Vocabulary' },
  { id: 'grammar', label: 'Grammar' },
  { id: 'conversation', label: 'Conversation' },
];

export const GENERAL_SCIENCE_TOPICS = [
  { id: 'biology', label: 'Biology' },
  { id: 'chemistry', label: 'Chemistry' },
  { id: 'physics', label: 'Physics' },
  { id: 'earthScience', label: 'Earth Science' },
];

export const MOTHER_TONGUE_TOPICS = [
  { id: 'yoruba', label: 'Yoruba' },
  { id: 'igbo', label: 'Igbo' },
  { id: 'hausa', label: 'Hausa' },
];

export const NERDC_MATH_TOPICS = [
  { id: 'nerdc_whole_numbers', label: 'Whole Numbers & Place Value' },
  { id: 'nerdc_fractions', label: 'Fractions & Ratios' },
  { id: 'nerdc_operations', label: 'Basic Operations' },
  { id: 'nerdc_open_sentences', label: 'Open Sentences' },
  { id: 'nerdc_measurement', label: 'Money, Length & Time' },
  { id: 'nerdc_geometry', label: 'Plane & 3D Shapes' },
];

export const NERDC_ENGLISH_TOPICS = [
  { id: 'nerdc_phonics', label: 'Phonics & Spelling' },
  { id: 'nerdc_grammar', label: 'Parts of Speech & Tenses' },
  { id: 'nerdc_comprehension', label: 'Vocabulary & Idioms' },
];

export const CURRICULA: CurriculumConfig[] = [
  {
    id: 'general',
    title: 'General Arena Curriculum',
    badge: 'Standard',
    desc: 'Core numeracy, literacy, science, and Nigerian languages for all age groups.',
    enabled: true,
    subjects: [
      {
        id: 'math',
        title: 'Mathematics',
        description: 'Arithmetic, equations, fractions, percentages, and problem solving.',
        defaultActions: ['addition'],
        topics: GENERAL_MATH_TOPICS,
      },
      {
        id: 'english',
        title: 'English Language',
        description: 'Vocabulary, grammar rules, and everyday conversation.',
        defaultActions: ['vocabulary'],
        topics: GENERAL_ENGLISH_TOPICS,
      },
      {
        id: 'science',
        title: 'Science',
        description: 'Biology, chemistry, physics, and earth science fundamentals.',
        defaultActions: ['biology'],
        topics: GENERAL_SCIENCE_TOPICS,
      },
      {
        id: 'motherTongue',
        title: 'Mother Tongue',
        description: 'Yoruba, Igbo, and Hausa greetings, numbers, and vocabulary.',
        defaultActions: ['yoruba'],
        topics: MOTHER_TONGUE_TOPICS,
      },
    ],
  },
  {
    id: 'nerdc',
    title: 'NERDC Nigerian Curriculum',
    badge: 'Primary 1 – JSS3',
    desc: 'Grade-aligned Nigerian Educational Research & Development Council topics.',
    enabled: true,
    subjects: [
      {
        id: 'math',
        title: 'Mathematics',
        description: 'Whole numbers, open sentences, measurement, and shapes.',
        defaultActions: ['nerdc_whole_numbers'],
        topics: NERDC_MATH_TOPICS,
      },
      {
        id: 'english',
        title: 'English Studies',
        description: 'Phonics, grammar, tenses, and vocabulary mastery.',
        defaultActions: ['nerdc_grammar'],
        topics: NERDC_ENGLISH_TOPICS,
      },
      {
        id: 'science',
        title: 'Basic Science',
        description: 'Living things, matter, energy, and our environment.',
        defaultActions: ['biology'],
        topics: GENERAL_SCIENCE_TOPICS,
      },
      {
        id: 'motherTongue',
        title: 'Nigerian Languages',
        description: 'Yoruba, Igbo, and Hausa cultural & language essentials.',
        defaultActions: ['yoruba'],
        topics: MOTHER_TONGUE_TOPICS,
      },
    ],
  },
];

export const QUESTION_BANK: Record<SubjectId, Record<Difficulty, Record<string, Question[]>>> = {
  math: {
    easy: {
      simpleEquations: [
        { prompt: 'x + 3 = 7. What is x?', options: ['3', '4', '5', '10'], answer: '4' },
        { prompt: 'x - 2 = 5. What is x?', options: ['3', '6', '7', '8'], answer: '7' },
        { prompt: '2 + x = 9. What is x?', options: ['6', '7', '8', '11'], answer: '7' },
        { prompt: 'x + 5 = 12. What is x?', options: ['5', '6', '7', '17'], answer: '7' },
      ],
      algebra: [
        { prompt: 'If a = 2, what is a + 5?', options: ['6', '7', '8', '10'], answer: '7' },
        { prompt: 'If b = 4, what is 2b?', options: ['6', '8', '10', '12'], answer: '8' },
        { prompt: 'Simplify: x + x', options: ['x', '2x', 'x²', '2'], answer: '2x' },
      ],
      fractions: [
        { prompt: 'What is half of 10?', options: ['2', '4', '5', '8'], answer: '5' },
        { prompt: '1/2 + 1/2 = ?', options: ['1/4', '1', '2', '3/2'], answer: '1' },
        { prompt: 'Which fraction is larger: 1/2 or 1/4?', options: ['1/2', '1/4', 'Equal', '0'], answer: '1/2' },
      ],
      percentages: [
        { prompt: 'What is 50% of 20?', options: ['5', '10', '15', '25'], answer: '10' },
        { prompt: 'What is 10% of 50?', options: ['5', '10', '15', '20'], answer: '5' },
        { prompt: '100% of 14 is:', options: ['1', '7', '14', '28'], answer: '14' },
      ],
      wordProblems: [
        { prompt: 'Ada has 4 apples and buys 5 more. How many apples now?', options: ['7', '8', '9', '10'], answer: '9' },
        { prompt: 'A bus has 12 seats. 4 are empty. How many are taken?', options: ['6', '7', '8', '9'], answer: '8' },
        { prompt: '3 bags each hold 2 books. Total books?', options: ['5', '6', '8', '9'], answer: '6' },
      ],
      indices: [
        { prompt: 'What is 2²?', options: ['2', '4', '6', '8'], answer: '4' },
        { prompt: 'What is 3²?', options: ['6', '9', '12', '27'], answer: '9' },
        { prompt: 'What is 5¹?', options: ['1', '5', '10', '25'], answer: '5' },
      ],
      nerdc_whole_numbers: [
        { prompt: 'What is the place value of 4 in 47?', options: ['4', '40', '7', '400'], answer: '40' },
        { prompt: 'Which number comes right after 89?', options: ['88', '90', '91', '99'], answer: '90' },
        { prompt: 'Count in twos: 2, 4, 6, ___', options: ['7', '8', '9', '10'], answer: '8' },
      ],
      nerdc_fractions: [
        { prompt: 'How many quarters make 1 whole?', options: ['2', '3', '4', '8'], answer: '4' },
        { prompt: '1/4 + 1/4 = ?', options: ['1/2', '1/8', '2/8', '1'], answer: '1/2' },
      ],
      nerdc_open_sentences: [
        { prompt: '□ + 6 = 11. Find □', options: ['4', '5', '6', '17'], answer: '5' },
        { prompt: '10 - □ = 3. Find □', options: ['6', '7', '8', '13'], answer: '7' },
      ],
      nerdc_measurement: [
        { prompt: 'How many minutes are in 1 hour?', options: ['30', '45', '60', '100'], answer: '60' },
        { prompt: '100 kobo equals how many Naira?', options: ['1', '10', '50', '100'], answer: '1' },
      ],
      nerdc_geometry: [
        { prompt: 'How many sides does a triangle have?', options: ['2', '3', '4', '5'], answer: '3' },
        { prompt: 'A square has how many equal sides?', options: ['2', '3', '4', '6'], answer: '4' },
      ],
    },
    medium: {
      simpleEquations: [
        { prompt: '2x + 4 = 14. What is x?', options: ['4', '5', '6', '9'], answer: '5' },
        { prompt: '3x - 5 = 16. What is x?', options: ['5', '6', '7', '8'], answer: '7' },
        { prompt: '5x = 45. What is x?', options: ['7', '8', '9', '10'], answer: '9' },
      ],
      algebra: [
        { prompt: 'Simplify: 3a + 4a - 2a', options: ['4a', '5a', '6a', '9a'], answer: '5a' },
        { prompt: 'If y = 6, what is 3y - 4?', options: ['12', '14', '16', '18'], answer: '14' },
        { prompt: 'Expand: 2(x + 3)', options: ['2x + 3', '2x + 5', '2x + 6', 'x + 6'], answer: '2x + 6' },
      ],
      fractions: [
        { prompt: '2/5 + 1/5 = ?', options: ['3/10', '3/5', '2/25', '1/5'], answer: '3/5' },
        { prompt: 'Simplify 6/12:', options: ['1/3', '1/2', '2/3', '3/4'], answer: '1/2' },
        { prompt: '3/4 of 24 = ?', options: ['12', '16', '18', '20'], answer: '18' },
      ],
      percentages: [
        { prompt: 'What is 25% of 80?', options: ['15', '20', '25', '30'], answer: '20' },
        { prompt: 'Express 3/4 as a percentage:', options: ['50%', '65%', '75%', '80%'], answer: '75%' },
        { prompt: '15% of 200 is:', options: ['20', '25', '30', '35'], answer: '30' },
      ],
      wordProblems: [
        { prompt: 'A notebook costs ₦250. How much do 4 notebooks cost?', options: ['₦800', '₦900', '₦1000', '₦1200'], answer: '₦1000' },
        { prompt: 'Tunde ran 3.5 km on Monday and 2.5 km on Tuesday. Total?', options: ['5 km', '6 km', '6.5 km', '7 km'], answer: '6 km' },
      ],
      indices: [
        { prompt: 'What is 2³?', options: ['6', '8', '9', '12'], answer: '8' },
        { prompt: 'What is 4² + 3²?', options: ['14', '24', '25', '49'], answer: '25' },
      ],
      nerdc_whole_numbers: [
        { prompt: 'What is the LCM of 4 and 6?', options: ['8', '10', '12', '24'], answer: '12' },
        { prompt: 'What is the HCF of 12 and 18?', options: ['3', '6', '9', '12'], answer: '6' },
      ],
      nerdc_fractions: [
        { prompt: 'Ratio 2:3 is equivalent to:', options: ['4:5', '4:6', '6:8', '3:2'], answer: '4:6' },
        { prompt: 'Convert 0.75 to a fraction:', options: ['1/4', '2/3', '3/4', '4/5'], answer: '3/4' },
      ],
      nerdc_open_sentences: [
        { prompt: '4 × □ = 36. Find □', options: ['7', '8', '9', '12'], answer: '9' },
        { prompt: '□ / 5 = 7. Find □', options: ['12', '30', '35', '40'], answer: '35' },
      ],
      nerdc_measurement: [
        { prompt: 'How many meters are in 2.5 km?', options: ['250 m', '2500 m', '25 m', '25000 m'], answer: '2500 m' },
        { prompt: 'Perimeter of a square of side 7 cm:', options: ['14 cm', '21 cm', '28 cm', '49 cm'], answer: '28 cm' },
      ],
      nerdc_geometry: [
        { prompt: 'Sum of angles in a triangle is:', options: ['90°', '180°', '270°', '360°'], answer: '180°' },
        { prompt: 'How many faces does a cube have?', options: ['4', '6', '8', '12'], answer: '6' },
      ],
    },
    difficult: {
      simpleEquations: [
        { prompt: '4(x - 2) = 20. What is x?', options: ['5', '6', '7', '8'], answer: '7' },
        { prompt: '3x + 7 = 2x + 15. What is x?', options: ['6', '8', '10', '22'], answer: '8' },
      ],
      algebra: [
        { prompt: 'Factorize: x² - 9', options: ['(x-3)²', '(x-3)(x+3)', '(x+9)(x-1)', 'x(x-9)'], answer: '(x-3)(x+3)' },
        { prompt: 'If 2x - y = 5 and x = 4, find y:', options: ['2', '3', '4', '5'], answer: '3' },
      ],
      fractions: [
        { prompt: '2/3 × 3/4 = ?', options: ['1/2', '5/7', '6/7', '8/9'], answer: '1/2' },
        { prompt: '5/6 - 1/3 = ?', options: ['1/2', '2/3', '4/3', '1/6'], answer: '1/2' },
      ],
      percentages: [
        { prompt: 'A ₦4000 shirt is discounted by 20%. New price?', options: ['₦3000', '₦3200', '₦3400', '₦3800'], answer: '₦3200' },
        { prompt: 'If a score rises from 40 to 50, what is the % increase?', options: ['10%', '20%', '25%', '30%'], answer: '25%' },
      ],
      wordProblems: [
        { prompt: 'A car travels 180 km in 3 hours. Average speed?', options: ['50 km/h', '60 km/h', '70 km/h', '90 km/h'], answer: '60 km/h' },
      ],
      indices: [
        { prompt: 'Simplify: 2³ × 2⁴', options: ['2⁷', '2¹²', '4⁷', '4¹²'], answer: '2⁷' },
        { prompt: 'What is 10⁰?', options: ['0', '1', '10', '100'], answer: '1' },
      ],
      nerdc_whole_numbers: [
        { prompt: 'Express 48 as a product of prime factors:', options: ['2⁴ × 3', '2³ × 6', '2² × 12', '4 × 12'], answer: '2⁴ × 3' },
      ],
      nerdc_fractions: [
        { prompt: 'Share ₦600 in the ratio 2:3. Larger share?', options: ['₦240', '₦300', '₦360', '₦400'], answer: '₦360' },
      ],
      nerdc_open_sentences: [
        { prompt: '2(□ + 3) = 18. Find □', options: ['5', '6', '7', '9'], answer: '6' },
      ],
      nerdc_measurement: [
        { prompt: 'Area of a triangle with base 10 cm and height 6 cm:', options: ['16 cm²', '30 cm²', '60 cm²', '20 cm²'], answer: '30 cm²' },
      ],
      nerdc_geometry: [
        { prompt: 'Each interior angle of an equilateral triangle is:', options: ['45°', '60°', '90°', '120°'], answer: '60°' },
      ],
    },
  },
  english: {
    easy: {
      vocabulary: [
        { prompt: 'Synonym for "Happy":', options: ['Joyful', 'Angry', 'Tired', 'Quiet'], answer: 'Joyful' },
        { prompt: 'Opposite of "Hot":', options: ['Warm', 'Cold', 'Dry', 'Bright'], answer: 'Cold' },
        { prompt: 'Synonym for "Fast":', options: ['Slow', 'Quick', 'Heavy', 'Small'], answer: 'Quick' },
        { prompt: 'Opposite of "Big":', options: ['Large', 'Huge', 'Small', 'Tall'], answer: 'Small' },
      ],
      grammar: [
        { prompt: 'Choose the plural of "Child":', options: ['Childs', 'Children', 'Childes', 'Child'], answer: 'Children' },
        { prompt: 'She ___ to school every day.', options: ['go', 'goes', 'going', 'gone'], answer: 'goes' },
        { prompt: 'Which word is a noun?', options: ['Run', 'Blue', 'Table', 'Quickly'], answer: 'Table' },
      ],
      conversation: [
        { prompt: 'Polite response to "Thank you":', options: ['Go away', "You're welcome", 'Maybe', 'Sorry'], answer: "You're welcome" },
        { prompt: 'Greeting used in the morning:', options: ['Good night', 'Good morning', 'Goodbye', 'See you'], answer: 'Good morning' },
      ],
      nerdc_phonics: [
        { prompt: 'Which word rhymes with "Cat"?', options: ['Dog', 'Hat', 'Cup', 'Sun'], answer: 'Hat' },
        { prompt: 'Which word starts with a vowel?', options: ['Ball', 'Apple', 'Tree', 'Book'], answer: 'Apple' },
      ],
      nerdc_grammar: [
        { prompt: 'A ___ of birds flew overhead.', options: ['flock', 'herd', 'pack', 'school'], answer: 'flock' },
        { prompt: 'The dog wagged ___ tail.', options: ['its', "it's", 'his', 'their'], answer: 'its' },
      ],
      nerdc_comprehension: [
        { prompt: 'What does "Cautious" mean?', options: ['Careful', 'Careless', 'Loud', 'Rude'], answer: 'Careful' },
      ],
    },
    medium: {
      vocabulary: [
        { prompt: 'Synonym for "Ancient":', options: ['Modern', 'Old', 'New', 'Fresh'], answer: 'Old' },
        { prompt: 'Antonym for "Generous":', options: ['Kind', 'Stingy', 'Brave', 'Polite'], answer: 'Stingy' },
        { prompt: 'Synonym for "Courageous":', options: ['Fearful', 'Brave', 'Shy', 'Weak'], answer: 'Brave' },
      ],
      grammar: [
        { prompt: 'Past participle of "Write":', options: ['Wrote', 'Written', 'Writing', 'Writes'], answer: 'Written' },
        { prompt: 'Neither Bola nor Tunde ___ late.', options: ['were', 'was', 'are', 'have'], answer: 'was' },
        { prompt: 'Which word is an adverb in "He ran swiftly"?', options: ['He', 'ran', 'swiftly', 'None'], answer: 'swiftly' },
      ],
      conversation: [
        { prompt: 'How do you politely ask to borrow a pen?', options: ['Give me pen!', 'May I borrow your pen, please?', 'Take pen now.', 'Pen is mine.'], answer: 'May I borrow your pen, please?' },
      ],
      nerdc_phonics: [
        { prompt: 'Which word has a silent "k"?', options: ['Kite', 'Knife', 'King', 'Kick'], answer: 'Knife' },
      ],
      nerdc_grammar: [
        { prompt: 'Kemi has ___ the blue dress.', options: ['choose', 'chose', 'chosen', 'choosing'], answer: 'chosen' },
      ],
      nerdc_comprehension: [
        { prompt: '"Break a leg" is an idiom meaning:', options: ['Get hurt', 'Good luck', 'Run fast', 'Sit down'], answer: 'Good luck' },
      ],
    },
    difficult: {
      vocabulary: [
        { prompt: 'Synonym for "Ephemeral":', options: ['Permanent', 'Short-lived', 'Massive', 'Hidden'], answer: 'Short-lived' },
        { prompt: 'Antonym for "Pragmatic":', options: ['Practical', 'Idealistic', 'Logical', 'Efficient'], answer: 'Idealistic' },
      ],
      grammar: [
        { prompt: 'Identify the figure of speech: "The wind whispered secrets."', options: ['Simile', 'Metaphor', 'Personification', 'Hyperbole'], answer: 'Personification' },
        { prompt: 'Had I known, I ___ earlier.', options: ['will arrive', 'would have arrived', 'arrived', 'arrive'], answer: 'would have arrived' },
      ],
      conversation: [
        { prompt: 'Most formal closing for a business letter:', options: ['Cheers', 'Yours faithfully', 'Later', 'Bestie'], answer: 'Yours faithfully' },
      ],
      nerdc_phonics: [
        { prompt: 'Which pair are homophones?', options: ['Read / Red', 'Flour / Flower', 'Cat / Cut', 'Big / Bag'], answer: 'Flour / Flower' },
      ],
      nerdc_grammar: [
        { prompt: 'Scarcely had the bell rung ___ the students stood up.', options: ['than', 'when', 'while', 'then'], answer: 'when' },
      ],
      nerdc_comprehension: [
        { prompt: '"A blessing in disguise" means:', options: ['A hidden curse', 'Something good that seemed bad at first', 'A secret gift', 'A sudden loss'], answer: 'Something good that seemed bad at first' },
      ],
    },
  },
  science: {
    easy: {
      biology: [
        { prompt: 'Which organ pumps blood through the body?', options: ['Lungs', 'Brain', 'Heart', 'Stomach'], answer: 'Heart' },
        { prompt: 'Plants need ___ from the sun to make food.', options: ['Sunlight', 'Smoke', 'Sand', 'Snow'], answer: 'Sunlight' },
      ],
      chemistry: [
        { prompt: 'What is the chemical symbol for Water?', options: ['CO2', 'H2O', 'O2', 'NaCl'], answer: 'H2O' },
        { prompt: 'Ice is water in which state?', options: ['Liquid', 'Gas', 'Solid', 'Plasma'], answer: 'Solid' },
      ],
      physics: [
        { prompt: 'What force pulls objects toward the Earth?', options: ['Magnetism', 'Gravity', 'Friction', 'Electricity'], answer: 'Gravity' },
        { prompt: 'Which object conducts electricity?', options: ['Wood', 'Plastic', 'Copper wire', 'Rubber'], answer: 'Copper wire' },
      ],
      earthScience: [
        { prompt: 'Which planet do we live on?', options: ['Mars', 'Venus', 'Earth', 'Jupiter'], answer: 'Earth' },
        { prompt: 'The Sun rises in the:', options: ['North', 'South', 'East', 'West'], answer: 'East' },
      ],
    },
    medium: {
      biology: [
        { prompt: 'Green pigment in plants used for photosynthesis:', options: ['Hemoglobin', 'Chlorophyll', 'Melanin', 'Keratin'], answer: 'Chlorophyll' },
        { prompt: 'Which blood cells fight infection?', options: ['Red blood cells', 'White blood cells', 'Platelets', 'Plasma'], answer: 'White blood cells' },
      ],
      chemistry: [
        { prompt: 'Chemical symbol for Sodium:', options: ['So', 'Sd', 'Na', 'K'], answer: 'Na' },
        { prompt: 'pH value of pure water is:', options: ['0', '5', '7', '14'], answer: '7' },
      ],
      physics: [
        { prompt: 'Unit of electrical resistance:', options: ['Volt', 'Ampere', 'Ohm', 'Watt'], answer: 'Ohm' },
        { prompt: 'Speed equals Distance divided by:', options: ['Mass', 'Time', 'Force', 'Acceleration'], answer: 'Time' },
      ],
      earthScience: [
        { prompt: 'Largest planet in our solar system:', options: ['Saturn', 'Earth', 'Jupiter', 'Neptune'], answer: 'Jupiter' },
        { prompt: 'Rocks formed from cooled magma are:', options: ['Sedimentary', 'Igneous', 'Metamorphic', 'Limestone'], answer: 'Igneous' },
      ],
    },
    difficult: {
      biology: [
        { prompt: 'RNA polymerase synthesizes:', options: ['DNA', 'RNA', 'Proteins', 'Lipids'], answer: 'RNA' },
        { prompt: 'Powerhouse organelle of the eukaryotic cell:', options: ['Ribosome', 'Golgi body', 'Mitochondrion', 'Lysosome'], answer: 'Mitochondrion' },
      ],
      chemistry: [
        { prompt: 'Atomic number of Carbon is:', options: ['4', '6', '8', '12'], answer: '6' },
        { prompt: 'Bonds formed by sharing electron pairs:', options: ['Ionic', 'Covalent', 'Metallic', 'Hydrogen'], answer: 'Covalent' },
      ],
      physics: [
        { prompt: 'SI unit of Force:', options: ['Joule', 'Watt', 'Newton', 'Pascal'], answer: 'Newton' },
        { prompt: 'Light bends when entering water due to:', options: ['Reflection', 'Refraction', 'Diffraction', 'Polarization'], answer: 'Refraction' },
      ],
      earthScience: [
        { prompt: 'Most abundant gas in Earth’s atmosphere:', options: ['Oxygen', 'Carbon dioxide', 'Nitrogen', 'Argon'], answer: 'Nitrogen' },
      ],
    },
  },
  motherTongue: {
    easy: {
      yoruba: [
        { prompt: 'In Yoruba, "Good morning" is:', options: ['E kaaro', 'E kaasan', 'E kale', 'O dabo'], answer: 'E kaaro' },
        { prompt: 'In Yoruba, "Water" is:', options: ['Omi', 'Ina', 'Ounje', 'Ile'], answer: 'Omi' },
        { prompt: 'In Yoruba, "Thank you" is:', options: ['E se', 'Pele', 'Bawo ni', 'Odabo'], answer: 'E se' },
      ],
      igbo: [
        { prompt: 'In Igbo, "Good morning" is:', options: ['Ututu oma', 'Ehihie oma', 'Mgbede oma', 'Ka omesia'], answer: 'Ututu oma' },
        { prompt: 'In Igbo, "Water" is:', options: ['Mmiri', 'Oku', 'Nri', 'Ulo'], answer: 'Mmiri' },
        { prompt: 'In Igbo, "Thank you" is:', options: ['Imela', 'Nnoo', 'Kedu', 'Biko'], answer: 'Imela' },
      ],
      hausa: [
        { prompt: 'In Hausa, "Good morning" is:', options: ['Ina kwana', 'Barka da yamma', 'Sai anjima', 'Yaya aiki'], answer: 'Ina kwana' },
        { prompt: 'In Hausa, "Water" is:', options: ['Ruwa', 'Wuta', 'Abinci', 'Gida'], answer: 'Ruwa' },
        { prompt: 'In Hausa, "Thank you" is:', options: ['Na gode', 'Sannu', 'Don Allah', 'Barka'], answer: 'Na gode' },
      ],
    },
    medium: {
      yoruba: [
        { prompt: 'What does "Bawo ni" mean in Yoruba?', options: ['How are you?', 'Goodbye', 'Come here', 'Sit down'], answer: 'How are you?' },
        { prompt: 'In Yoruba, number 5 is:', options: ['Eeta', 'Eerin', 'Aarun', 'Eefa'], answer: 'Aarun' },
      ],
      igbo: [
        { prompt: 'What does "Kedu" mean in Igbo?', options: ['How are you?', 'Good night', 'Thank you', 'Please'], answer: 'How are you?' },
        { prompt: 'In Igbo, number 2 is:', options: ['Otu', 'Abuo', 'Ato', 'Ano'], answer: 'Abuo' },
      ],
      hausa: [
        { prompt: 'What does "Lafiya lau" mean in Hausa?', options: ['Very fine', 'Good night', 'I am hungry', 'See you'], answer: 'Very fine' },
        { prompt: 'In Hausa, number 3 is:', options: ['Daya', 'Biyu', 'Uku', 'Hudu'], answer: 'Uku' },
      ],
    },
    difficult: {
      yoruba: [
        { prompt: 'In Yoruba, "Teacher" is:', options: ['Oluko', 'Akeko', 'Dokita', 'Agbe'], answer: 'Oluko' },
      ],
      igbo: [
        { prompt: 'In Igbo, "Teacher" is:', options: ['Onye nkuzi', 'Nwa akwukwo', 'Dibia', 'Onye oru'], answer: 'Onye nkuzi' },
      ],
      hausa: [
        { prompt: 'In Hausa, "Teacher" is:', options: ['Malami', 'Dalibi', 'Likita', 'Manomi'], answer: 'Malami' },
      ],
    },
  },
};
