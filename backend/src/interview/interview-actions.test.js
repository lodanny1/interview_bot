const test = require('node:test');
const assert = require('node:assert/strict');
const { codingEligible, codingState, parseInterviewAction, CODING_PREFIX, SUBMISSION_PREFIX } = require('./interview-actions');
const action = (intent, response) => ({ text: JSON.stringify({ intent, response }) });
test('coding eligibility is restricted to software roles and technical/mixed focus', () => {
  for (const role of ['Software Engineer','Senior Software Engineer','Software Development Engineer Intern','Machine Learning Engineer','Data Scientist','Full Stack Developer']) {
    assert.equal(codingEligible({ role, interviewType: 'technical' }), true, role);
  }
  for (const role of ['Mechanical Engineer','Nurse','Physician','Civil Engineer','Product Manager','Clinical Data Scientist','Solutions Architect']) {
    assert.equal(codingEligible({ role, interviewType: 'technical', title: 'Software Engineer' }), false, role);
  }
  assert.equal(codingEligible({ role: 'Software Engineer', interviewType: 'behavioral' }), false);
  assert.equal(codingEligible({ role: 'entry', title: 'Software Engineer practice', interviewType: 'mixed' }), true);
  assert.equal(codingEligible({ role: 'entry', title: 'General mock', interviewType: 'technical' }), false);
});
test('coding state survives reload and remains used after solution', () => {
  const messages = [{ role: 'assistant', content: CODING_PREFIX + 'Reverse a list' }, { role: 'user', content: 'Can I use Python?' }, { role: 'assistant', content: 'Yes.' }];
  assert.deepEqual(codingState(messages), { used: true, active: true });
  messages.push({ role: 'user', content: SUBMISSION_PREFIX + 'Python):\nreturn head' });
  assert.deepEqual(codingState(messages), { used: true, active: false });
});
test('structured actions are parsed and disallowed coding is blocked', () => {
  const response = action('CODING_QUESTION', 'Reverse a list');
  assert.equal(parseInterviewAction(response, { allowCoding: true }).text, CODING_PREFIX + 'Reverse a list');
  assert.equal(parseInterviewAction(response).intent, 'CONTINUE_INTERVIEW');
  assert.equal(parseInterviewAction(action('END_INTERVIEW', 'Good luck!')).intent, 'END_INTERVIEW');
  assert.equal(parseInterviewAction(action('END_INTERVIEW', 'Good luck!'), { allowEnding: false }).intent, 'CONTINUE_INTERVIEW');
  assert.equal(parseInterviewAction({ text: 'I have to go.' }).intent, 'CONTINUE_INTERVIEW');
  assert.equal(parseInterviewAction({ text: '{bad JSON' }).intent, 'CONTINUE_INTERVIEW');
});

const { explicitExit, codingDue, enforceInterviewAction } = require('./interview-actions');
test('plain-text closing still ends on a clear exit request, not a career story', () => {
  for (const content of ["Sorry, I'm short on time. I have to go.", "Hey, I need to leave early.", "Can we end the interview?", "Let's wrap up."]) assert.equal(explicitExit(content), true, content);
  for (const content of ["I had to leave my previous company.", "My manager said I have to go.", "Can we move on to the next question?", "Can we take a break?", 'I have to go to the office every day.', 'Coding solution (Python):\n# I have to go']) assert.equal(explicitExit(content), false, content);
  const response = enforceInterviewAction({text: 'Good luck!', intent: 'CONTINUE_INTERVIEW'}, [{role:'user',content:"Sorry, I'm short on time. I have to go."}], {role:'Software Engineer',interviewType:'technical'});
  assert.equal(response.intent, 'END_INTERVIEW');
});
test('coding exercise is guaranteed after the introduction answer only for eligible roles', () => {
  const conversation = [{role:'assistant',content:'Tell me about your project.'},{role:'user',content:'I implemented a serverless data pipeline.'},{role:'assistant',content:'How did it work?'},{role:'user',content:'It handled events using a queue.'}];
  const prompt = {role:'Software Engineering',interviewType:'technical'};
  assert.equal(codingDue(conversation.slice(0,1),prompt), false);
  assert.equal(codingDue(conversation.slice(0,2),prompt), true);
  assert.equal(codingDue([{role:"user",content:"Could you clarify that?"}],prompt), false);
  assert.equal(codingDue(conversation,prompt), true);
  const result = enforceInterviewAction({text:'Another question?',intent:'CONTINUE_INTERVIEW'},conversation,prompt);
  assert.equal(result.intent,'CODING_QUESTION');
  assert.ok(result.text.startsWith(CODING_PREFIX));
  assert.equal(codingDue([...conversation,{role:'assistant',content:result.text}],prompt), false);
  assert.equal(codingDue(conversation,{role:'Mechanical Engineer',interviewType:'technical'}),false);
  assert.equal(codingDue(conversation,{role:'Software Engineer',interviewType:'behavioral'}),false);
});

const { introductionMessage } = require('./interview-actions');
test('introduction uses display name and announces coding only for eligible roles', () => {
  assert.match(introductionMessage('Danny', { role:'Software Engineer', interviewType:'technical' }), /^Hello, Danny!.*coding exercise.*introduce yourself\?/);
  assert.doesNotMatch(introductionMessage('Danny', { role:'Mechanical Engineer', interviewType:'technical' }), /coding exercise/);
  assert.match(introductionMessage('person@example.com', { role:'Software Engineer', interviewType:'technical' }), /^Hello!/);
  assert.equal(codingDue([{role:'user',content:"I'm Danny."}], {role:'Software Engineer',interviewType:'technical'}), true);
});

test('recognizes conversational filler in an explicit exit, not a longer story', () => {
  assert.equal(explicitExit("Sorry, yeah, I kind of have to go right now."), true);
  assert.equal(explicitExit("I really need to leave right now."), true);
  assert.equal(explicitExit("I kind of have to go to work every day."), false);
  assert.equal(explicitExit("My manager said I have to go right now."), false);
});
test('preserves a coding clarification even if the model repeats the coding action', () => {
  const response = parseInterviewAction(action('CODING_QUESTION', 'Yes, negative numbers and zero are allowed.'), {codingActive:true});
  assert.equal(response.intent, 'CONTINUE_INTERVIEW');
  assert.equal(response.text, 'Yes, negative numbers and zero are allowed.');
});
