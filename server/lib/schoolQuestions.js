// server/lib/schoolQuestions.js
//
// GLOOBAL School's first question bank, for the Question Centre in Helloo
// (lib/questionCentre.js). Three class bands × four subjects × fifteen
// questions, written for Indian school children (NCERT-level topics).
//
// Each question is [id, question, options, why]. The FIRST option is always
// the right one: the Question Centre shuffles the options for every round
// and keeps the order on the server, so a child never sees the answer's
// position and the answer never leaves the server before they reply.
//
// Adding questions: keep ids unique and never reuse or renumber one (old
// rounds point at them). Check every fact against an NCERT book before adding.

const BANDS = ['1-5', '6-8', '9-12'];
const SUBJECTS = ['maths', 'science', 'english', 'gk'];
const SUBJECT_NAMES = { maths: 'Maths', science: 'Science', english: 'English', gk: 'General knowledge' };
const BAND_NAMES = { '1-5': 'Class 1–5', '6-8': 'Class 6–8', '9-12': 'Class 9–12' };

const RAW = {
  '1-5': {
    maths: [
      ['p-m-01', '7 + 8 = ?', ['15', '14', '16', '13'], '7 + 8: count on 8 from 7 and you reach 15.'],
      ['p-m-02', '9 × 6 = ?', ['54', '56', '45', '63'], 'Nine sixes make 54.'],
      ['p-m-03', 'Which number is the largest?', ['990', '909', '199', '99'], '990 has 9 hundreds and 9 tens, more than 909.'],
      ['p-m-04', '100 − 37 = ?', ['63', '73', '67', '53'], '37 + 63 = 100, so 100 − 37 = 63.'],
      ['p-m-05', 'How many sides does a hexagon have?', ['6', '5', '7', '8'], '"Hexa" means six.'],
      ['p-m-06', 'What is half of 48?', ['24', '22', '26', '28'], '24 + 24 = 48.'],
      ['p-m-07', '3 baskets have 4 apples each. How many apples in all?', ['12', '7', '10', '16'], '3 groups of 4 is 3 × 4 = 12.'],
      ['p-m-08', 'How many minutes are there in one hour?', ['60', '30', '100', '24'], 'One hour has 60 minutes.'],
      ['p-m-09', 'Which fraction is equal to one half?', ['2/4', '1/3', '3/4', '2/3'], '2 out of 4 equal parts is the same as 1 out of 2.'],
      ['p-m-10', '₹50 − ₹18 = ?', ['₹32', '₹42', '₹38', '₹28'], '₹18 + ₹32 = ₹50.'],
      ['p-m-11', 'What comes next: 5, 10, 15, 20, …?', ['25', '22', '30', '24'], 'The numbers go up by 5 each time.'],
      ['p-m-12', '56 ÷ 7 = ?', ['8', '6', '7', '9'], '7 × 8 = 56.'],
      ['p-m-13', 'What is the place value of 4 in 342?', ['40', '4', '400', '4,000'], 'The 4 is in the tens place: 4 tens = 40.'],
      ['p-m-14', 'A square has sides of 5 cm. What is its perimeter?', ['20 cm', '10 cm', '25 cm', '15 cm'], 'Perimeter = 4 sides × 5 cm = 20 cm.'],
      ['p-m-15', 'How many days are there in two weeks?', ['14', '7', '12', '15'], 'One week has 7 days, so two weeks have 14.'],
    ],
    science: [
      ['p-s-01', 'Which part of a plant makes its food?', ['Leaf', 'Root', 'Stem', 'Flower'], 'Leaves use sunlight, air and water to make food.'],
      ['p-s-02', 'Which gas does our body need from the air we breathe?', ['Oxygen', 'Carbon dioxide', 'Smoke', 'Steam'], 'Our body uses oxygen to get energy from food.'],
      ['p-s-03', 'Water turns into ice when it becomes very …', ['cold', 'hot', 'salty', 'sweet'], 'Water freezes into ice at 0 °C.'],
      ['p-s-04', 'Which of these animals is a mammal?', ['Cow', 'Frog', 'Sparrow', 'Snake'], 'Mammals feed their babies milk, like a cow.'],
      ['p-s-05', 'How many legs does an insect have?', ['6', '4', '8', '10'], 'All insects have six legs. Spiders have eight and are not insects.'],
      ['p-s-06', 'Which star is closest to the Earth?', ['The Sun', 'The Pole Star', 'The Moon', 'Mars'], 'The Sun is a star. The Moon and Mars are not stars.'],
      ['p-s-07', 'Which sense organ helps us smell?', ['Nose', 'Eyes', 'Ears', 'Skin'], 'We smell with our nose.'],
      ['p-s-08', 'What is a baby frog called?', ['Tadpole', 'Calf', 'Cub', 'Kid'], 'A frog starts life as a tadpole in water.'],
      ['p-s-09', 'Which of these gives out its own light?', ['The Sun', 'The Moon', 'A mirror', 'A book'], 'The Moon and a mirror only reflect light.'],
      ['p-s-10', 'Plants take in water through their …', ['roots', 'leaves', 'flowers', 'fruits'], 'Roots soak up water from the soil.'],
      ['p-s-11', 'Which food is rich in protein?', ['Dal', 'Sugar', 'Salt', 'Ghee'], 'Pulses like dal help our body grow and repair.'],
      ['p-s-12', 'Which planet do we live on?', ['Earth', 'Mars', 'Venus', 'Jupiter'], 'We live on Earth, the third planet from the Sun.'],
      ['p-s-13', 'Which of these is a living thing?', ['A tree', 'A stone', 'A chair', 'A bicycle'], 'A tree grows, breathes and needs food and water.'],
      ['p-s-14', 'Which bird cannot fly?', ['Ostrich', 'Crow', 'Parrot', 'Pigeon'], 'The ostrich is too heavy to fly, but it runs very fast.'],
      ['p-s-15', 'What does our heart pump around the body?', ['Blood', 'Air', 'Food', 'Water'], 'The heart pumps blood to every part of the body.'],
    ],
    english: [
      ['p-e-01', 'What is the opposite of "hot"?', ['cold', 'warm', 'big', 'wet'], 'Hot and cold are opposites.'],
      ['p-e-02', 'What is the plural of "child"?', ['children', 'childs', 'childes', 'childrens'], 'One child, many children.'],
      ['p-e-03', 'Which word is a noun (a naming word)?', ['table', 'run', 'happy', 'quickly'], 'A table is a thing, so "table" is a noun.'],
      ['p-e-04', 'She ___ to school every day.', ['goes', 'go', 'going', 'gone'], 'With "she", we say "goes".'],
      ['p-e-05', 'Which word rhymes with "cat"?', ['hat', 'dog', 'cup', 'sun'], 'Cat and hat both end in "-at".'],
      ['p-e-06', 'What is the opposite of "big"?', ['small', 'tall', 'long', 'wide'], 'Big and small are opposites.'],
      ['p-e-07', 'Which spelling is correct?', ['friend', 'freind', 'frend', 'freand'], 'Friend: f-r-i-e-n-d.'],
      ['p-e-08', 'Which letter is a vowel?', ['e', 'b', 'k', 't'], 'The vowels are a, e, i, o and u.'],
      ['p-e-09', 'What is the past tense of "eat"?', ['ate', 'eated', 'eats', 'eating'], 'Today I eat; yesterday I ate.'],
      ['p-e-10', 'Choose the word that fits: "I have ___ apple."', ['an', 'a', 'two', 'many'], 'We use "an" before a vowel sound, like apple.'],
      ['p-e-11', 'In "The red ball is mine", which word describes the ball?', ['red', 'ball', 'is', 'mine'], '"Red" tells us what the ball is like: it is an adjective.'],
      ['p-e-12', 'Which sentence is correct?', ['I have a pen.', 'I has a pen.', 'I having a pen.', 'I haves a pen.'], 'With "I", we say "have".'],
      ['p-e-13', 'What is the plural of "mouse"?', ['mice', 'mouses', 'mices', 'meese'], 'One mouse, many mice.'],
      ['p-e-14', 'Which word tells how something is done: "She ran quickly"?', ['quickly', 'she', 'ran', 'none of these words'], '"Quickly" tells us how she ran: it is an adverb.'],
      ['p-e-15', 'Which word means the same as "happy"?', ['glad', 'sad', 'angry', 'tired'], 'Glad and happy mean the same.'],
    ],
    gk: [
      ['p-g-01', 'What is the capital of India?', ['New Delhi', 'Mumbai', 'Kolkata', 'Chennai'], 'New Delhi is the capital of India.'],
      ['p-g-02', 'What is the national animal of India?', ['Tiger', 'Lion', 'Elephant', 'Peacock'], 'The tiger is India\'s national animal.'],
      ['p-g-03', 'What is the national bird of India?', ['Peacock', 'Parrot', 'Sparrow', 'Eagle'], 'The peacock is India\'s national bird.'],
      ['p-g-04', 'How many colours are in the stripes of India\'s flag?', ['3', '2', '4', '5'], 'Saffron, white and green. The chakra in the middle is navy blue.'],
      ['p-g-05', 'Who is called the Father of the Nation in India?', ['Mahatma Gandhi', 'Jawaharlal Nehru', 'Bhagat Singh', 'Subhas Chandra Bose'], 'Mahatma Gandhi led India\'s freedom struggle with non-violence.'],
      ['p-g-06', 'On which day is India\'s Independence Day?', ['15 August', '26 January', '2 October', '14 November'], 'India became independent on 15 August 1947.'],
      ['p-g-07', 'Which festival is called the festival of lights?', ['Diwali', 'Holi', 'Eid', 'Christmas'], 'On Diwali, homes are lit with diyas.'],
      ['p-g-08', 'Which is the largest ocean in the world?', ['Pacific Ocean', 'Indian Ocean', 'Atlantic Ocean', 'Arctic Ocean'], 'The Pacific is the biggest and deepest ocean.'],
      ['p-g-09', 'In which city is the Taj Mahal?', ['Agra', 'Delhi', 'Jaipur', 'Lucknow'], 'The Taj Mahal stands on the Yamuna river in Agra.'],
      ['p-g-10', 'On which day is Children\'s Day celebrated in India?', ['14 November', '5 September', '26 January', '15 August'], 'It is the birthday of Jawaharlal Nehru, who loved children.'],
      ['p-g-11', 'What is the national flower of India?', ['Lotus', 'Rose', 'Sunflower', 'Marigold'], 'The lotus is India\'s national flower.'],
      ['p-g-12', 'Which is the longest river in India?', ['Ganga', 'Yamuna', 'Godavari', 'Narmada'], 'The Ganga flows about 2,500 km through India.'],
      ['p-g-13', 'Which animal is called the "ship of the desert"?', ['Camel', 'Horse', 'Elephant', 'Donkey'], 'Camels can walk for days in the desert without water.'],
      ['p-g-14', 'Who wrote India\'s national anthem, "Jana Gana Mana"?', ['Rabindranath Tagore', 'Bankim Chandra Chatterjee', 'Sarojini Naidu', 'Premchand'], 'Rabindranath Tagore wrote it.'],
      ['p-g-15', 'How many months are there in a year?', ['12', '10', '11', '13'], 'January to December: 12 months.'],
    ],
  },
  '6-8': {
    maths: [
      ['m-m-01', 'What is the LCM of 4 and 6?', ['12', '24', '2', '10'], '12 is the smallest number both 4 and 6 divide.'],
      ['m-m-02', 'What is the HCF of 18 and 24?', ['6', '3', '12', '2'], '6 is the largest number that divides both.'],
      ['m-m-03', '−7 + 12 = ?', ['5', '−5', '19', '−19'], 'Start at −7 and move 12 steps up: you reach 5.'],
      ['m-m-04', 'What is the value of 2³?', ['8', '6', '9', '5'], '2 × 2 × 2 = 8.'],
      ['m-m-05', 'What is 25% of 80?', ['20', '25', '40', '16'], '25% is one quarter, and a quarter of 80 is 20.'],
      ['m-m-06', 'The three angles of a triangle add up to …', ['180°', '90°', '270°', '360°'], 'The angles of every triangle add up to 180°.'],
      ['m-m-07', 'Solve: x + 9 = 15', ['x = 6', 'x = 24', 'x = 5', 'x = 9'], 'Take 9 from both sides: x = 15 − 9 = 6.'],
      ['m-m-08', 'What is the area of a rectangle 8 cm long and 5 cm wide?', ['40 cm²', '13 cm²', '26 cm²', '45 cm²'], 'Area = length × width = 8 × 5 = 40 cm².'],
      ['m-m-09', 'Which of these is a prime number?', ['29', '21', '27', '33'], '29 has only two factors, 1 and 29. 21 = 3 × 7, 27 = 3 × 9, 33 = 3 × 11.'],
      ['m-m-10', 'What is 3/4 as a decimal?', ['0.75', '0.34', '0.43', '0.7'], '3 ÷ 4 = 0.75.'],
      ['m-m-11', 'What is 18/24 in its simplest form?', ['3/4', '2/3', '4/5', '5/6'], 'Divide top and bottom by 6: 18/24 = 3/4.'],
      ['m-m-12', 'What is the square root of 144?', ['12', '14', '16', '72'], '12 × 12 = 144.'],
      ['m-m-13', '25 sweets are shared in the ratio 2 : 3. How many are in the larger share?', ['15', '10', '12', '13'], '5 parts in all, each part is 5 sweets, so 3 parts = 15.'],
      ['m-m-14', 'What is the average of 4, 8 and 12?', ['8', '6', '10', '24'], '(4 + 8 + 12) ÷ 3 = 24 ÷ 3 = 8.'],
      ['m-m-15', 'How many degrees is a straight angle?', ['180°', '90°', '360°', '45°'], 'A straight line makes an angle of 180°.'],
    ],
    science: [
      ['m-s-01', 'What is the chemical formula of water?', ['H₂O', 'CO₂', 'O₂', 'NaCl'], 'Water is two hydrogen atoms joined to one oxygen atom.'],
      ['m-s-02', 'Which part of the cell is called its powerhouse?', ['Mitochondria', 'Nucleus', 'Ribosome', 'Cell wall'], 'Mitochondria release energy from food.'],
      ['m-s-03', 'Which gas do plants give out during photosynthesis?', ['Oxygen', 'Carbon dioxide', 'Nitrogen', 'Hydrogen'], 'Plants take in carbon dioxide and give out oxygen.'],
      ['m-s-04', 'What is the SI unit of force?', ['Newton', 'Joule', 'Watt', 'Pascal'], 'Force is measured in newtons (N).'],
      ['m-s-05', 'Which planet is called the Red Planet?', ['Mars', 'Venus', 'Jupiter', 'Saturn'], 'Iron oxide (rust) in its soil makes Mars look red.'],
      ['m-s-06', 'Which vitamin does our skin make in sunlight?', ['Vitamin D', 'Vitamin A', 'Vitamin C', 'Vitamin B12'], 'Sunlight on the skin helps the body make vitamin D.'],
      ['m-s-07', 'Which blood cells fight germs?', ['White blood cells', 'Red blood cells', 'Platelets', 'Plasma'], 'White blood cells protect us from infection.'],
      ['m-s-08', 'Lemon juice is …', ['acidic', 'basic', 'neutral', 'a metal'], 'Lemons contain citric acid, which tastes sour.'],
      ['m-s-09', 'Which of these is a good conductor of electricity?', ['Copper', 'Wood', 'Plastic', 'Rubber'], 'Metals like copper let electricity flow; that is why wires are copper.'],
      ['m-s-10', 'At sea level, water boils at …', ['100 °C', '50 °C', '90 °C', '120 °C'], 'Pure water boils at 100 °C at sea level.'],
      ['m-s-11', 'Which part of the eye controls how much light enters it?', ['Iris', 'Retina', 'Lens', 'Cornea'], 'The iris makes the pupil bigger or smaller.'],
      ['m-s-12', 'What is it called when a liquid turns into a gas at its surface?', ['Evaporation', 'Condensation', 'Freezing', 'Melting'], 'Wet clothes dry because water evaporates.'],
      ['m-s-13', 'Which organs clean the blood and make urine?', ['Kidneys', 'Lungs', 'Heart', 'Stomach'], 'The kidneys filter waste out of the blood.'],
      ['m-s-14', 'Lack of iodine in food can cause …', ['goitre', 'scurvy', 'rickets', 'night blindness'], 'Iodine is needed by the thyroid gland; iodised salt prevents goitre.'],
      ['m-s-15', 'Light travels fastest through …', ['a vacuum', 'water', 'glass', 'oil'], 'Light slows down in water, glass and oil.'],
    ],
    english: [
      ['m-e-01', 'Which word means the same as "brave"?', ['courageous', 'cowardly', 'weak', 'lazy'], 'Brave and courageous are synonyms.'],
      ['m-e-02', 'Which word is the opposite of "ancient"?', ['modern', 'old', 'historic', 'early'], 'Ancient means very old; modern means new.'],
      ['m-e-03', 'In "She sings beautifully", which word is the verb?', ['sings', 'She', 'beautifully', 'There is no verb.'], '"Sings" is the action.'],
      ['m-e-04', 'Which is the passive form of "Ram wrote a letter"?', ['A letter was written by Ram.', 'A letter is written by Ram.', 'A letter has written Ram.', 'Ram was written a letter.'], 'Past tense active becomes "was written" in the passive.'],
      ['m-e-05', 'Neither of the boys ___ here.', ['is', 'are', 'were', 'have'], '"Neither" means not one of the two, so it takes "is".'],
      ['m-e-06', 'Which word completes "a ___ of fish"?', ['school', 'herd', 'flock', 'pack'], 'A group of fish is a school.'],
      ['m-e-07', 'What does "break the ice" mean?', ['To start a friendly conversation', 'To break something', 'To feel cold', 'To stop talking'], 'People "break the ice" when they first start talking.'],
      ['m-e-08', 'Which word is a conjunction?', ['and', 'quickly', 'beautiful', 'under'], '"And" joins words or sentences.'],
      ['m-e-09', 'What is the plural of "analysis"?', ['analyses', 'analysises', 'analysis', 'analysies'], 'Words ending in -is change to -es: analysis, analyses.'],
      ['m-e-10', 'He has lived here ___ 2015.', ['since', 'for', 'from', 'by'], 'Use "since" with a point in time.'],
      ['m-e-11', 'Which spelling is correct?', ['necessary', 'neccessary', 'necesary', 'neccesary'], 'One c, double s: necessary.'],
      ['m-e-12', '"The sun rises in the east." Which tense is this?', ['Simple present', 'Present continuous', 'Simple past', 'Simple future'], 'We use the simple present for facts that are always true.'],
      ['m-e-13', 'The cat is hiding ___ the table.', ['under', 'quickly', 'and', 'very'], '"Under" is a preposition that tells us where.'],
      ['m-e-14', 'What is one word for "a person who writes poems"?', ['poet', 'novelist', 'painter', 'editor'], 'A poet writes poems.'],
      ['m-e-15', 'What is the comparative form of "good"?', ['better', 'gooder', 'best', 'more good'], 'Good, better, best.'],
    ],
    gk: [
      ['m-g-01', 'Who was the first Prime Minister of India?', ['Jawaharlal Nehru', 'Sardar Vallabhbhai Patel', 'Mahatma Gandhi', 'Rajendra Prasad'], 'Nehru was Prime Minister from 1947 to 1964.'],
      ['m-g-02', 'When did the Constitution of India come into effect?', ['26 January 1950', '15 August 1947', '26 November 1949', '2 October 1950'], 'That is why we celebrate Republic Day on 26 January.'],
      ['m-g-03', 'Which is the largest state of India by area?', ['Rajasthan', 'Uttar Pradesh', 'Madhya Pradesh', 'Maharashtra'], 'Rajasthan covers about a tenth of India\'s land.'],
      ['m-g-04', 'What is India\'s space agency called?', ['ISRO', 'NASA', 'ESA', 'DRDO'], 'ISRO is the Indian Space Research Organisation.'],
      ['m-g-05', 'In 2023, Chandrayaan-3 landed near which part of the Moon?', ['Its south pole', 'Its north pole', 'Its equator', 'Its far side'], 'India became the first country to land near the Moon\'s south pole.'],
      ['m-g-06', 'Which is the highest mountain peak in the world?', ['Mount Everest', 'K2', 'Kangchenjunga', 'Nanda Devi'], 'Everest is about 8,849 m high.'],
      ['m-g-07', 'What is the currency of Japan?', ['Yen', 'Yuan', 'Won', 'Ringgit'], 'Japan uses the yen; China the yuan; Korea the won.'],
      ['m-g-08', 'Who is called the "Missile Man of India"?', ['A. P. J. Abdul Kalam', 'C. V. Raman', 'Homi Bhabha', 'Vikram Sarabhai'], 'Dr Kalam led India\'s missile programme and later became President.'],
      ['m-g-09', 'Which is the smallest continent?', ['Australia', 'Europe', 'Antarctica', 'South America'], 'Australia is the smallest continent.'],
      ['m-g-10', 'Which river is called the "Dakshin Ganga"?', ['Godavari', 'Krishna', 'Kaveri', 'Narmada'], 'The Godavari is the longest river of south India.'],
      ['m-g-11', 'How many states does India have?', ['28', '26', '29', '30'], 'India has 28 states and 8 union territories.'],
      ['m-g-12', 'Ustad Zakir Hussain was famous for playing which instrument?', ['Tabla', 'Sitar', 'Flute', 'Santoor'], 'He was one of the world\'s greatest tabla players.'],
      ['m-g-13', 'How often are the Summer Olympic Games held?', ['Every 4 years', 'Every 2 years', 'Every 3 years', 'Every 5 years'], 'The Summer Olympics come once every four years.'],
      ['m-g-14', 'Which Indian scientist won the Nobel Prize in Physics in 1930?', ['C. V. Raman', 'Homi Bhabha', 'Jagadish Chandra Bose', 'Satyendra Nath Bose'], 'He discovered the Raman effect in the scattering of light.'],
      ['m-g-15', 'Which country has the largest population?', ['India', 'China', 'United States', 'Indonesia'], 'India passed China in 2023, by United Nations estimates.'],
    ],
  },
  '9-12': {
    maths: [
      ['s-m-01', 'What are the roots of x² − 5x + 6 = 0?', ['2 and 3', '−2 and −3', '1 and 6', '−1 and 6'], 'x² − 5x + 6 = (x − 2)(x − 3).'],
      ['s-m-02', 'sin 30° = ?', ['1/2', '√3/2', '1', '0'], 'sin 30° is one half.'],
      ['s-m-03', 'What is the sum of the first 10 natural numbers?', ['55', '45', '50', '100'], 'n(n + 1)/2 = 10 × 11 / 2 = 55.'],
      ['s-m-04', 'What is the probability of getting heads when tossing a fair coin?', ['1/2', '0', '1/4', '1'], 'Two equally likely outcomes, one of them heads.'],
      ['s-m-05', 'What is the distance between (0, 0) and (3, 4)?', ['5', '7', '25', '12'], '√(3² + 4²) = √25 = 5.'],
      ['s-m-06', 'What is log₁₀ 1000?', ['3', '2', '10', '100'], '10³ = 1000.'],
      ['s-m-07', 'What is the derivative of x²?', ['2x', 'x', 'x³/3', '2'], 'd/dx of xⁿ is n·xⁿ⁻¹, so x² gives 2x.'],
      ['s-m-08', 'What is the area of a circle of radius 7 cm? (Take π = 22/7.)', ['154 cm²', '44 cm²', '49 cm²', '22 cm²'], 'πr² = 22/7 × 7 × 7 = 154 cm².'],
      ['s-m-09', 'What is the 10th term of the AP 2, 5, 8, …?', ['29', '32', '30', '27'], 'a + 9d = 2 + 9 × 3 = 29.'],
      ['s-m-10', 'If tan θ = 1 and 0° < θ < 90°, what is θ?', ['45°', '30°', '60°', '90°'], 'tan 45° = 1.'],
      ['s-m-11', 'For two positive whole numbers, HCF × LCM equals …', ['their product', 'their sum', 'their difference', 'their ratio'], 'For example 4 and 6: HCF 2 × LCM 12 = 24 = 4 × 6.'],
      ['s-m-12', '(a + b)² = ?', ['a² + 2ab + b²', 'a² + b²', 'a² − 2ab + b²', '2a + 2b'], 'Multiply out (a + b)(a + b).'],
      ['s-m-13', 'In how many ways can 3 different books be arranged on a shelf?', ['6', '3', '9', '27'], '3! = 3 × 2 × 1 = 6.'],
      ['s-m-14', 'The number √2 is …', ['irrational', 'rational', 'an integer', 'a whole number'], '√2 cannot be written as a fraction of two integers.'],
      ['s-m-15', 'What is the volume of a cube with sides of 3 cm?', ['27 cm³', '9 cm³', '18 cm³', '81 cm³'], '3 × 3 × 3 = 27 cm³.'],
    ],
    science: [
      ['s-s-01', 'Newton\'s second law of motion says F = ?', ['ma', 'mv', 'm/a', 'mgh'], 'Force = mass × acceleration.'],
      ['s-s-02', 'What is the atomic number of carbon?', ['6', '12', '8', '14'], 'Carbon has 6 protons. 12 is its usual mass number.'],
      ['s-s-03', 'What is the pH of pure water at 25 °C?', ['7', '0', '10', '14'], 'Pure water is neutral: pH 7.'],
      ['s-s-04', 'What is the unit of electrical resistance?', ['Ohm', 'Volt', 'Ampere', 'Watt'], 'Resistance is measured in ohms (Ω).'],
      ['s-s-05', 'What does DNA stand for?', ['Deoxyribonucleic acid', 'Dinitrogen acid', 'Deoxyribose nitrate', 'Double nucleic acid'], 'DNA carries genetic information.'],
      ['s-s-06', 'Which gas makes up most of the Earth\'s atmosphere?', ['Nitrogen', 'Oxygen', 'Carbon dioxide', 'Argon'], 'About 78% of air is nitrogen; about 21% is oxygen.'],
      ['s-s-07', 'Acceleration due to gravity at the Earth\'s surface is about …', ['9.8 m/s²', '6.67 m/s²', '1.6 m/s²', '98 m/s²'], 'g ≈ 9.8 m/s². 1.6 m/s² is the Moon\'s.'],
      ['s-s-08', 'Ohm\'s law: V = ?', ['IR', 'I/R', 'R/I', 'I²R'], 'Voltage = current × resistance.'],
      ['s-s-09', 'Which part of the brain keeps the body balanced?', ['Cerebellum', 'Cerebrum', 'Medulla', 'Hypothalamus'], 'The cerebellum coordinates movement and balance.'],
      ['s-s-10', 'The speed of light in a vacuum is about …', ['3 × 10⁸ m/s', '3 × 10⁶ m/s', '3 × 10⁴ m/s', '340 m/s'], 'About 300,000 km every second. 340 m/s is roughly the speed of sound.'],
      ['s-s-11', 'What is the chemical name of common salt?', ['Sodium chloride', 'Sodium carbonate', 'Calcium carbonate', 'Potassium chloride'], 'Common salt is NaCl.'],
      ['s-s-12', 'Which of these is a noble gas?', ['Neon', 'Nitrogen', 'Oxygen', 'Chlorine'], 'Neon is in group 18 and hardly reacts.'],
      ['s-s-13', 'What is the working unit of the kidney called?', ['Nephron', 'Neuron', 'Alveolus', 'Villus'], 'Each kidney has about a million nephrons.'],
      ['s-s-14', 'Which lens corrects short-sightedness (myopia)?', ['Concave lens', 'Convex lens', 'Cylindrical lens', 'No lens can'], 'A concave lens spreads light so it focuses on the retina.'],
      ['s-s-15', 'What is the valency of oxygen?', ['2', '1', '3', '4'], 'Oxygen needs two electrons to fill its outer shell.'],
    ],
    english: [
      ['s-e-01', 'What does "meticulous" mean?', ['Very careful about details', 'Careless', 'Quick', 'Noisy'], 'A meticulous person checks every detail.'],
      ['s-e-02', 'Which word is the opposite of "benevolent"?', ['malevolent', 'kind', 'generous', 'gentle'], 'Benevolent means wishing good; malevolent means wishing harm.'],
      ['s-e-03', 'He said, "I am tired." In reported speech this is …', ['He said that he was tired.', 'He said that I am tired.', 'He said he is tired me.', 'He told that he tired.'], 'The pronoun changes to "he" and "am" goes back to "was".'],
      ['s-e-04', '"The wind whispered through the trees." Which figure of speech is this?', ['Personification', 'Simile', 'Metaphor', 'Alliteration'], 'The wind is given a human action, whispering.'],
      ['s-e-05', 'If I ___ you, I would apologise.', ['were', 'was', 'am', 'be'], 'For imagined situations we use "were" with every person.'],
      ['s-e-06', 'What does "ubiquitous" mean?', ['Found everywhere', 'Rare', 'Ancient', 'Dangerous'], 'Mobile phones are ubiquitous: they are everywhere.'],
      ['s-e-07', 'Which of these is a complex sentence?', ['I stayed home because it rained.', 'I stayed home.', 'It rained, and I stayed home.', 'Stay home!'], 'It has a main clause and a dependent clause joined by "because".'],
      ['s-e-08', 'What does "a piece of cake" mean?', ['Something very easy', 'A dessert', 'A small part', 'A reward'], '"The test was a piece of cake" means it was very easy.'],
      ['s-e-09', 'One of my friends ___ a doctor.', ['is', 'are', 'were', 'be'], 'The subject is "one", which is singular.'],
      ['s-e-10', 'Who wrote "Romeo and Juliet"?', ['William Shakespeare', 'Charles Dickens', 'Jane Austen', 'Mark Twain'], 'Shakespeare wrote it in the 1590s.'],
      ['s-e-11', 'What is one word for "government by the people"?', ['Democracy', 'Monarchy', 'Dictatorship', 'Anarchy'], 'From the Greek demos (people) and kratos (rule).'],
      ['s-e-12', 'Which sentence is punctuated correctly?', ['It\'s raining, isn\'t it?', 'Its raining, isn\'t it?', 'Its\' raining isnt it?', 'It\'s raining isn\'t it.'], '"It\'s" means "it is", and a question tag needs a comma and a question mark.'],
      ['s-e-13', 'What does "ephemeral" mean?', ['Lasting a very short time', 'Lasting for ever', 'Very heavy', 'Very colourful'], 'A soap bubble is ephemeral.'],
      ['s-e-14', 'She is good ___ mathematics.', ['at', 'in', 'on', 'for'], 'We say "good at" a subject or skill.'],
      ['s-e-15', 'Which line uses alliteration?', ['Peter Piper picked a peck of pickled peppers.', 'Life is a journey.', 'As brave as a lion.', 'The clock laughed at me.'], 'Alliteration repeats the same first sound: p, p, p.'],
    ],
    gk: [
      ['s-g-01', 'Who is known as the chief architect of the Indian Constitution?', ['B. R. Ambedkar', 'Jawaharlal Nehru', 'Sardar Vallabhbhai Patel', 'Rajendra Prasad'], 'Dr Ambedkar chaired the Constitution\'s Drafting Committee.'],
      ['s-g-02', 'In which year was the Reserve Bank of India set up?', ['1935', '1947', '1950', '1969'], 'The RBI began working on 1 April 1935.'],
      ['s-g-03', 'Which Article of the Indian Constitution abolishes untouchability?', ['Article 17', 'Article 14', 'Article 21', 'Article 32'], 'Article 17 abolishes untouchability in any form.'],
      ['s-g-04', 'In which year did India introduce GST?', ['2017', '2014', '2016', '2019'], 'GST began on 1 July 2017.'],
      ['s-g-05', 'Who was the first woman born in India to go to space?', ['Kalpana Chawla', 'Sunita Williams', 'Tessy Thomas', 'Ritu Karidhal'], 'Kalpana Chawla flew on the Space Shuttle in 1997.'],
      ['s-g-06', 'Which organisation built and runs UPI?', ['NPCI', 'RBI', 'SBI', 'SEBI'], 'The National Payments Corporation of India launched UPI in 2016.'],
      ['s-g-07', 'Which scientist is called the father of India\'s Green Revolution?', ['M. S. Swaminathan', 'Verghese Kurien', 'Homi Bhabha', 'Vikram Sarabhai'], 'He helped India grow far more wheat and rice.'],
      ['s-g-08', 'Where is the headquarters of the United Nations?', ['New York', 'Geneva', 'Paris', 'Vienna'], 'The UN headquarters is in New York City.'],
      ['s-g-09', 'Which is the largest planet in our solar system?', ['Jupiter', 'Saturn', 'Neptune', 'Earth'], 'More than 1,300 Earths could fit inside Jupiter.'],
      ['s-g-10', 'Who wrote "The Discovery of India"?', ['Jawaharlal Nehru', 'Mahatma Gandhi', 'Rabindranath Tagore', 'B. R. Ambedkar'], 'Nehru wrote it in Ahmednagar Fort prison in 1944.'],
      ['s-g-11', 'Unless dissolved early, how long is a Lok Sabha\'s term?', ['5 years', '4 years', '6 years', '3 years'], 'The Constitution sets the Lok Sabha\'s term at five years.'],
      ['s-g-12', 'Which Indian state has the longest coastline?', ['Gujarat', 'Tamil Nadu', 'Andhra Pradesh', 'Kerala'], 'Gujarat has the longest coastline of any Indian state, on the Arabian Sea.'],
      ['s-g-13', 'What is the minimum age to vote in India?', ['18', '16', '21', '25'], 'The voting age was lowered from 21 to 18 in 1989.'],
      ['s-g-14', 'Who is called the "Iron Man of India"?', ['Sardar Vallabhbhai Patel', 'Bhagat Singh', 'Lal Bahadur Shastri', 'Jawaharlal Nehru'], 'He united more than 560 princely states into India.'],
      ['s-g-15', 'Which scientist is linked to India\'s White Revolution in milk?', ['Verghese Kurien', 'M. S. Swaminathan', 'C. V. Raman', 'A. P. J. Abdul Kalam'], 'Through Amul and Operation Flood, India became the largest milk producer.'],
    ],
  },
};

const QUESTIONS = [];
const BY_ID = new Map();
for (const band of BANDS) {
  for (const subject of SUBJECTS) {
    for (const [id, q, options, why] of RAW[band][subject]) {
      const item = { id, band, subject, q, options, why };
      QUESTIONS.push(item);
      BY_ID.set(id, item);
    }
  }
}

const bandForClass = (classLevel) => {
  const c = Number(classLevel);
  if (c >= 1 && c <= 5) return '1-5';
  if (c >= 6 && c <= 8) return '6-8';
  if (c >= 9 && c <= 12) return '9-12';
  return null;
};

module.exports = { QUESTIONS, BY_ID, BANDS, SUBJECTS, SUBJECT_NAMES, BAND_NAMES, bandForClass };
