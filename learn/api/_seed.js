const P = (s) => s.trim();
const COURSES = [
  { title: 'Story Time with Animal Tales', emoji: '📖', color: '#1f6f50',
    description: 'Four classic animal stories, told simply, with a talk-about question after each one. Read together with your child.',
    modules: [
      { title: 'Tales of Friendship', lessons: [
        { title: 'The Lion and the Mouse', prompt: 'Has your child helped someone this week, even in a small way? Tell us what happened.',
          body: P(`One hot afternoon a big lion fell asleep under a tree. A tiny mouse ran across his paw and woke him up. The lion caught the mouse and roared, "How dare you!"

The mouse squeaked, "Please let me go, Lion. One day I will help you." The lion laughed. How could a tiny mouse help the king of the jungle? But he let the mouse go.

A few days later the lion was caught in a hunter's net. He roared and roared, but he could not get out. The little mouse heard him and came running. Nibble, nibble, nibble. The mouse chewed through the ropes and the lion was free.

"Thank you, little friend," said the lion. "Even the smallest friend can be a big help."

Talk about it:
- Why did the lion let the mouse go?
- How did the mouse help the lion?
- Can you think of a time you helped someone smaller or bigger than you?`) },
        { title: 'The Monkey and the Crocodile', prompt: 'What would you say to a friend who tells a fib? Share how your child answered.',
          body: P(`A monkey lived in a big jamun tree beside a river. Every day he shared sweet fruit with a crocodile who swam by. They became good friends.

One day the crocodile's wife said, "I want to taste a monkey's heart!" The crocodile felt sad, but he invited the monkey for a ride across the river. Halfway across, he told the monkey the truth.

The monkey thought fast. "Oh dear, my heart is hanging on the tree! Take me back and I will fetch it." The crocodile swam back. The monkey jumped up the tree and called down, "A friend who is not honest is no friend at all!"

Talk about it:
- Was the crocodile being a good friend? Why not?
- How did the monkey stay calm?
- Why is telling the truth important?`) },
      ] },
      { title: 'Tales of Cleverness', lessons: [
        { title: 'The Thirsty Crow', prompt: 'Try the pebble experiment at home with a glass of water. What did your child notice?',
          body: P(`It was a very hot day and a crow was very thirsty. He flew here and there looking for water. At last he saw a clay pot. There was a little water at the bottom, but his beak could not reach it.

The crow thought and thought. Then he saw some small pebbles on the ground. He picked up one pebble and dropped it in the pot. Plop! He dropped another, and another. Slowly the water came up higher and higher.

At last the crow could reach the water and drink. "Where there is a will, there is a way," he said.

Try it at home:
- Put a little water in a tall glass.
- Drop in clean pebbles one by one.
- Watch the water rise, just like in the story.`) },
        { title: 'The Hare and the Tortoise', requireComment: true, prompt: 'Ask your child, "Why did the tortoise win?" and write their answer here. This one helps you finish the lesson.',
          body: P(`A speedy hare laughed at a slow tortoise. "You are so slow!" he said. The tortoise smiled and said, "Let us have a race."

The animals gathered to watch. "Ready, steady, go!" The hare zoomed far ahead. He looked back and saw the tortoise was a tiny dot. "I have lots of time," he thought, and he lay down for a nap.

The tortoise kept walking, step by step, without stopping. When the hare woke up, the tortoise was almost at the finish line! The hare ran as fast as he could, but it was too late. The tortoise had won.

Talk about it:
- Why did the hare lose?
- What does the tortoise teach us about trying every day?`) },
      ] },
    ] },
  { title: 'Rhymes and Poetry at Home', emoji: '🎵', color: '#b45309',
    description: 'Clapping rhymes, rain songs and a family poem. Short, joyful lessons to do on the sofa or at bedtime.',
    modules: [
      { title: 'Rhymes to Clap and Sing', lessons: [
        { title: 'Clap and Count', prompt: 'Which rhyme did your child enjoy most? Did they make up a new line?',
          body: P(`Clap along as you say each line. Go slowly the first time, then faster!

Clap, clap, one, the day has begun.
Clap, clap, two, I see the sky so blue.
Clap, clap, three, a bird is on the tree.
Clap, clap, four, who is at the door?
Clap, clap, five, I am happy to be alive!

Ideas:
- Let your child choose the clapping speed: slow like a snail, fast like a rabbit.
- Change the last word of a line and see what funny rhyme you can make.`) },
        { title: 'Rain, Rain, Pitter-Patter', prompt: 'What sounds can your child hear when it rains? Share their list!',
          body: P(`Rain, rain, pitter-patter,
Dancing on the window, clatter-clatter.
Puddles here and puddles there,
Splash my boots without a care!

Rain, rain, drip and drop,
Fill the pond and never stop.
Soon the sun will come to play,
And rainbows will arrive today!

Ideas:
- Tap your fingers on a table for the pitter-patter.
- Stomp softly for the splash.
- Draw a rainbow after the poem.`) },
      ] },
      { title: 'Make Your Own Poem', lessons: [
        { title: 'Words that Sound Alike', prompt: 'Share one pair of rhyming words your child found, like cat and hat.',
          body: P(`Words that end with the same sound are called rhyming words. Cat and hat rhyme. Sun and fun rhyme.

Play the rhyme game:
- Say a word, like "bee".
- Ask your child for a word that sounds the same: "tree", "key", "me".
- Silly words are allowed! Rhymes do not have to be real words.

A tiny poem to finish:
I see a cat,
She wears a hat.
She sits on a mat,
And that is that!`) },
        { title: 'Our Family Poem', requireComment: true, prompt: 'Write your family poem (2 to 4 short lines) here for everyone to enjoy. Posting it completes this lesson.',
          body: P(`Now it is your turn to be the poet. Write a short poem about your family together.

How to do it:
- Pick a topic: your home, your pet, grandma's kitchen.
- Choose one rhyming pair, like "home" and "roam".
- Write two to four short lines. Your child can say the words while you write.
- Read it out loud with big voices.

Example:
In our house we laugh all day,
Mummy sings and we all play.
Papa cooks and we all eat,
Family time is always sweet!`) },
      ] },
    ] },
  { title: 'Reading Together: Tips for Parents', emoji: '🌳', color: '#4f46e5',
    description: 'Two short lessons on making reading a happy daily habit, even if you only have ten minutes.',
    modules: [
      { title: 'Getting Started', lessons: [
        { title: 'Ten Minutes a Day', prompt: 'When is the best reading time in your home? Share your routine to inspire other parents.',
          body: P(`You do not need hours. Ten happy minutes every day builds a love of books.

Simple routine ideas:
- Read after dinner or just before sleep.
- Keep a small basket of books where your child can reach them.
- Let your child pick the book, even if it is the same one again.
- Turn off the TV and phone for these ten minutes.

Reading the same book many times is good. Children learn new words and love the feeling of knowing what comes next.`) },
        { title: 'Asking Good Questions', prompt: 'What was the best question your child asked about a story? Tell us!',
          body: P(`Good questions turn reading into a conversation.

Questions to try:
- Before: "What do you think this book is about? Look at the picture."
- During: "What do you think will happen next?"
- After: "Which part did you like best? Why?"
- Feelings: "How do you think the character felt?"

There are no wrong answers. Listen, smile and ask "What else?" to help your child say more.`) },
      ] },
    ] },
];

const COMMENTS = {
  'The Lion and the Mouse': [
    ['Priya (Aarav\'s mom)', 'Aarav helped his little cousin tie her shoelaces. He said, "Like the mouse!" 😊'],
    ['Rohan (Diya\'s dad)', 'Diya shared her crayons with a new classmate today. She loved this story.'],
  ],
  'The Thirsty Crow': [['Priya (Aarav\'s mom)', 'We tried the pebbles in a glass. Aarav was amazed when the water climbed up!']],
  'Clap and Count': [['Meera (Kabir\'s mom)', 'Kabir made up "Clap, clap, six, pick up sticks!" and now we say it every morning.']],
};

module.exports = async function seed(sql) {
  const t = (await sql(`INSERT INTO users(name,phone,role) VALUES('Reading Tree Teacher','seed-teacher','teacher') RETURNING id`))[0].id;
  const users = {};
  const uid = async (name) => users[name] || (users[name] = (await sql(`INSERT INTO users(name,phone) VALUES($1,$2) RETURNING id`, [name, 'seed-' + Object.keys(users).length]))[0].id);
  let cp = 0;
  for (const c of COURSES) {
    const cid = (await sql(`INSERT INTO courses(title,description,emoji,color,position) VALUES($1,$2,$3,$4,$5) RETURNING id`, [c.title, c.description, c.emoji, c.color, cp++]))[0].id;
    let mp = 0;
    for (const m of c.modules) {
      const mid = (await sql(`INSERT INTO modules(course_id,title,position) VALUES($1,$2,$3) RETURNING id`, [cid, m.title, mp++]))[0].id;
      let lp = 0;
      for (const l of m.lessons) {
        const lid = (await sql(`INSERT INTO lessons(module_id,title,body,prompt,require_comment,position) VALUES($1,$2,$3,$4,$5,$6) RETURNING id`, [mid, l.title, l.body, l.prompt, !!l.requireComment, lp++]))[0].id;
        await sql(`INSERT INTO comments(lesson_id,user_id,body) VALUES($1,$2,$3)`, [lid, t, 'Welcome! ' + l.prompt]);
        for (const [n, b] of COMMENTS[l.title] || []) await sql(`INSERT INTO comments(lesson_id,user_id,body) VALUES($1,$2,$3)`, [lid, await uid(n), b]);
      }
    }
  }
};
