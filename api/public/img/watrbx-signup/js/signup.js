(function () {
    function byId(id) {
        return document.getElementById(id);
    }

    function setText(id, text) {
        var el = byId(id);
        if (el) el.textContent = text || "";
    }

    function validate(form) {
        var username = form.username.value.trim();
        var password = form.password.value;
        var confirm = form.passwordConfirm.value;
        var valid = true;

        setText("UsernameInputValidation", "");
        setText("PasswordInputValidation", "");
        setText("PasswordConfirmInputValidation", "");

        if (username.length < 3 || username.length > 21 || !/^[A-Za-z0-9._ ]+$/.test(username)) {
            setText("UsernameInputValidation", "Username must be 3-21 characters.");
            valid = false;
        }

        if (password.length < 6) {
            setText("PasswordInputValidation", "Password is too short.");
            valid = false;
        }

        if (password !== confirm) {
            setText("PasswordConfirmInputValidation", "Passwords do not match.");
            valid = false;
        }

        return valid;
    }

    document.addEventListener("DOMContentLoaded", function () {
        var form = byId("SignupForm");
        var button = byId("SignupButton");
        var gender = byId("GenderInput");

        Array.prototype.forEach.call(document.querySelectorAll(".gender-circle"), function (el) {
            el.addEventListener("click", function () {
                Array.prototype.forEach.call(document.querySelectorAll(".gender-circle"), function (other) {
                    other.classList.remove("selected-gender");
                });
                el.classList.add("selected-gender");
                if (gender) gender.value = el.getAttribute("data-gender") || "1";
            });
        });

        if (button && form) {
            button.addEventListener("click", function () {
                if (validate(form)) form.submit();
            });
        }
    });
})();
