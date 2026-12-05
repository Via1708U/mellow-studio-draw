// 登录与注册页的交互：切换面板、表单校验、错误提示与登录后的跳转。
import {auth, AuthError} from './auth.js?v=2';

const page = document.querySelector('#login');
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

if (page) {
  const tabs = [...page.querySelectorAll('[data-auth-tab]')];
  const hint = page.querySelector('#authHint');
  const forms = {
    login: page.querySelector('#loginForm'),
    register: page.querySelector('#registerForm')
  };
  const status = {
    login: page.querySelector('#loginStatus'),
    register: page.querySelector('#registerStatus')
  };

  function setError(input, message) {
    const holder = document.querySelector(`#${input.id}Error`);
    if (holder) holder.textContent = message || '';
    if (message) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  }

  function clearErrors(form) {
    form.querySelectorAll('.auth-error').forEach(node => { node.textContent = ''; });
    form.querySelectorAll('[aria-invalid]').forEach(node => node.removeAttribute('aria-invalid'));
    const box = status[form === forms.login ? 'login' : 'register'];
    if (box) {
      box.textContent = '';
      box.classList.remove('is-success');
    }
  }

  function setTab(name, {sync = true, focus = false} = {}) {
    const isLogin = name !== 'register';
    tabs.forEach(tab => {
      const selected = tab.dataset.authTab === (isLogin ? 'login' : 'register');
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
    });
    Object.entries(forms).forEach(([key, form]) => {
      form.hidden = key !== (isLogin ? 'login' : 'register');
      clearErrors(form);
    });
    if (hint) {
      hint.textContent = isLogin
        ? '还没有账号？切换到注册，用邮箱就能开始。'
        : '注册后如果收到确认邮件，请先点击邮件里的链接。';
    }
    if (focus) {
      const input = forms[isLogin ? 'login' : 'register'].querySelector('input');
      input?.focus();
    }
    if (sync) {
      const target = isLogin ? 'login' : 'register';
      if (location.hash !== `#${target}`) location.hash = target;
    }
  }

  function validate(form) {
    let ok = true;
    const isLogin = form === forms.login;
    const email = form.elements.email;
    const password = form.elements.password;
    const address = email.value.trim();
    if (!address) {
      setError(email, '请填写邮箱。');
      ok = false;
    } else if (!EMAIL.test(address)) {
      setError(email, '邮箱格式看起来不太对。');
      ok = false;
    }
    if (isLogin) {
      if (!password.value) {
        setError(password, '请填写密码。');
        ok = false;
      }
      return ok;
    }
    const name = form.elements.displayName;
    const confirm = form.elements.confirm;
    if (name.value.trim().length > 24) {
      setError(name, '称呼请控制在 24 个字以内。');
      ok = false;
    }
    if (password.value.length < 8) {
      setError(password, '密码至少需要 8 位。');
      ok = false;
    } else if (password.value.length > 72) {
      setError(password, '密码请控制在 72 位以内。');
      ok = false;
    }
    if (confirm.value !== password.value) {
      setError(confirm, '两次输入的密码不一样。');
      ok = false;
    }
    return ok;
  }

  function messageOf(error) {
    if (!(error instanceof AuthError)) return '这一步没有完成，请稍后再试。';
    if (error.code === 'NETWORK') return '连不上 Supabase，请检查网络和项目地址配置。';
    if (error.code === 'NOT_CONFIGURED') return '还没有配置 Supabase，请先填写 supabase-config.js。';
    if (error.code === 'TOO_MANY_REQUESTS' || error.code === 'over_request_rate_limit') return '尝试得有点频繁，歇一会儿再试。';
    return error.message;
  }

  async function submit(form, task, box, onSuccess) {
    const button = form.querySelector('[type="submit"]');
    const fields = [...form.querySelectorAll('input')];
    const idle = button.textContent;
    fields.forEach(input => { input.readOnly = true; });
    button.disabled = true;
    button.textContent = form === forms.login ? '正在登录…' : '正在注册…';
    if (box) {
      box.textContent = form === forms.login ? '正在确认账号…' : '正在创建账号…';
      box.classList.remove('is-success');
    }
    try {
      const result = await task();
      if (onSuccess) {
        onSuccess(result);
        return;
      }
      if (box) {
        box.textContent = form === forms.login ? '登录成功，正在回到画室…' : '注册成功，正在进入画室…';
        box.classList.add('is-success');
      }
      const next = auth.takeNext();
      location.hash = next === 'practice' ? 'practice' : next === 'home' ? 'home' : 'gallery';
    } catch (error) {
      if (box) box.textContent = messageOf(error);
    } finally {
      fields.forEach(input => { input.readOnly = false; });
      button.disabled = false;
      button.textContent = idle;
    }
  }

  forms.login.addEventListener('submit', event => {
    event.preventDefault();
    clearErrors(forms.login);
    if (!validate(forms.login)) return;
    const {email, password} = forms.login.elements;
    submit(forms.login, () => auth.login(email.value.trim(), password.value), status.login);
  });

  forms.register.addEventListener('submit', event => {
    event.preventDefault();
    clearErrors(forms.register);
    if (!validate(forms.register)) return;
    const {email, password, displayName} = forms.register.elements;
    submit(forms.register, () => auth.register({
      email: email.value.trim(),
      password: password.value,
      displayName: displayName.value.trim()
    }), status.register, result => {
      if (!result?.needsConfirmation) return;
      setTab('login', {focus: true});
      if (status.login) {
        status.login.textContent = '注册成功。请到邮箱点击确认链接，然后回来登录。';
        status.login.classList.add('is-success');
      }
    });
  });

  [...forms.login.elements, ...forms.register.elements].forEach(input => {
    if (input.tagName !== 'INPUT') return;
    input.addEventListener('input', () => setError(input, ''));
  });

  tabs.forEach(tab => tab.addEventListener('click', () => setTab(tab.dataset.authTab, {focus: true})));

  page.querySelectorAll('[data-auth-eye]').forEach(button => {
    button.addEventListener('click', () => {
      const input = document.querySelector(`#${button.dataset.authEye}`);
      if (!input) return;
      const reveal = input.type === 'password';
      input.type = reveal ? 'text' : 'password';
      button.setAttribute('aria-pressed', String(reveal));
      button.textContent = reveal ? '隐藏' : '显示';
    });
  });

  document.addEventListener('mellow:page', event => {
    if (event.detail === 'login') setTab('login', {sync: false});
    if (event.detail === 'register') setTab('register', {sync: false});
  });

  document.addEventListener('mellow:auth', event => {
    if (!event.detail?.user) return;
    page.querySelectorAll('.auth-error').forEach(node => { node.textContent = ''; });
  });

  setTab(location.hash.slice(1) === 'register' ? 'register' : 'login', {sync: false});
}
